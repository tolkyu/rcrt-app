'use client';

import {
  hashKey,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import type { useCandidateCardAccess } from './use-candidate-card-access';

type OpeningFacts = {
  candidateId: string;
  version: number;
  token: string;
  allowed: boolean;
  formerEmployee: boolean | undefined;
};
export type CandidateActionOpening = {
  [Mode in 'set' | 'clear' | 'merge']: OpeningFacts & { mode: Mode };
}['set' | 'clear' | 'merge'];
export type CandidateActionAuthority = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'capture' | 'captureMutation'
>;
export type CandidateActionLifetimeProps = {
  opening?: CandidateActionOpening;
  authority?: CandidateActionAuthority;
};
export type CandidateActionFailure =
  'stale' | 'gone' | 'forbidden' | 'mfaRequired';

class ActionLifetime {
  private failure: CandidateActionFailure | null = null;
  private active = false;
  private generation = 0;
  private listeners = new Set<() => void>();
  constructor(
    private client: QueryClient,
    readonly opening: CandidateActionOpening,
  ) {
    this.scan();
  }
  readonly retire = (failure: CandidateActionFailure) => {
    if (this.failure !== null) return;
    this.failure = failure;
    this.generation += 1;
    for (const listener of this.listeners) listener();
  };
  private scan() {
    const state = this.client.getQueryState(
      queryKeys.candidate(this.opening.candidateId),
    );
    const error = state?.error;
    if (
      error instanceof ApiError &&
      (error.status === 403 ||
        error.status === 404 ||
        error.code === 'MFA_REQUIRED' ||
        isSessionLoss(error))
    ) {
      this.retire(
        error.code === 'MFA_REQUIRED'
          ? 'mfaRequired'
          : error.status === 404
            ? 'gone'
            : 'forbidden',
      );
      return;
    }
    if (state?.status !== 'success' || state.data === undefined) return;
    const parsed = candidateCardSchema.safeParse(state.data);
    if (!parsed.success) {
      this.retire('stale');
      return;
    }
    const card = parsed.data;
    const allowed =
      this.opening.mode === 'merge'
        ? card.canMerge
        : this.opening.mode === 'set'
          ? card.canSetFormerEmployee
          : card.canClearFormerEmployee;
    if (
      card.id.toLowerCase() !== this.opening.candidateId.toLowerCase() ||
      card.version !== this.opening.version ||
      !allowed ||
      allowed !== this.opening.allowed ||
      card.formerEmployee !== this.opening.formerEmployee
    )
      this.retire('stale');
  }
  readonly snapshot = () => this.failure;
  readonly subscribe = (listener: () => void) => {
    this.active = true;
    this.listeners.add(listener);
    const cache = this.client.getQueryCache();
    const hash = hashKey(queryKeys.candidate(this.opening.candidateId));
    const stop = cache.subscribe((event) => {
      if (event.query.queryHash === hash && event.query === cache.get(hash))
        this.scan();
    });
    this.scan();
    return () => {
      this.active = false;
      this.generation += 1;
      stop();
      this.listeners.delete(listener);
    };
  };
  capture() {
    const generation = this.generation;
    return {
      isCurrent: () =>
        this.active && this.failure === null && this.generation === generation,
    };
  }
}

export function useCandidateActionLifetime(opening: CandidateActionOpening) {
  const client = useQueryClient();
  const [stored, setStored] = useState(
    () => new ActionLifetime(client, opening),
  );
  let lifetime = stored;
  if (
    stored.opening.token !== opening.token ||
    stored.opening.candidateId !== opening.candidateId
  ) {
    lifetime = new ActionLifetime(client, opening);
    setStored(lifetime);
  }
  const failure = useSyncExternalStore(
    lifetime.subscribe,
    lifetime.snapshot,
    lifetime.snapshot,
  );
  return {
    failure,
    retire: lifetime.retire,
    capture: () => lifetime.capture(),
  };
}
