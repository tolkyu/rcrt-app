'use client';

import { hashKey, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import type { useCandidateCardAccess } from './use-candidate-card-access';
import {
  CandidateActionHistory,
  type CandidateActionOpening,
} from './candidate-action-opening';
export type {
  CandidateActionOpening,
  CandidateActionFailure,
} from './candidate-action-opening';

export type CandidateActionAuthority = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'capture' | 'captureMutation'
>;
export type CandidateActionLifetimeProps = {
  opening?: CandidateActionOpening;
  history?: CandidateActionHistory;
  authority?: CandidateActionAuthority;
};
export function useCandidateActionLifetime(
  opening: CandidateActionOpening,
  retained?: CandidateActionHistory,
) {
  const client = useQueryClient();
  const [stored, setStored] = useState(
    () => new CandidateActionHistory(client, opening, false),
  );
  let history = retained ?? stored;
  if (
    !retained &&
    (stored.opening.token !== opening.token ||
      stored.opening.candidateId !== opening.candidateId)
  ) {
    history = new CandidateActionHistory(client, opening, false);
    setStored(history);
  }
  const validate = useCallback(() => {
    const state = client.getQueryState(
      queryKeys.candidate(history.opening.candidateId),
    );
    if (
      state?.status === 'success' &&
      state.data !== undefined &&
      !candidateCardSchema.safeParse(state.data).success
    )
      history.retire('stale');
  }, [client, history]);
  validate();
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!retained) history.start();
      const remove = history.subscribe(listener);
      const cache = client.getQueryCache();
      const hash = hashKey(queryKeys.candidate(history.opening.candidateId));
      const stop = cache.subscribe((event) => {
        if (event.query.queryHash === hash && event.query === cache.get(hash))
          validate();
      });
      validate();
      return () => {
        stop();
        remove();
        if (!retained) history.pause();
      };
    },
    [client, history, retained, validate],
  );
  const failure = useSyncExternalStore(
    subscribe,
    history.snapshot,
    history.snapshot,
  );
  return { failure, retire: history.retire, capture: () => history.capture() };
}
