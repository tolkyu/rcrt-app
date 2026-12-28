'use client';

import {
  hashKey,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { queryKeys } from '@/lib/query-keys';
import type { PipelineFailure } from '@/lib/application-pipeline';
import type { ApplicationActionCode } from '@/lib/application-actions';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';

class PipelineLifetime {
  private failure: PipelineFailure | null = null;
  private generation = 0;
  private listeners = new Set<() => void>();
  constructor(
    private client: QueryClient,
    private candidateId: string,
    private applicationId: string,
    private openedVersion: number,
    private action: ApplicationActionCode | 'FORCE_MOVE',
  ) {
    this.scan();
  }
  readonly dispose = (failure: PipelineFailure) => {
    if (this.failure !== null) return;
    this.failure = failure;
    this.generation += 1;
    for (const listener of this.listeners) listener();
  };
  private scan() {
    const state = this.client.getQueryState(
      queryKeys.candidate(this.candidateId),
    );
    if (state?.status !== 'success' || state.data === undefined) return;
    const card = candidateCardSchema.safeParse(state.data);
    if (!card.success) return;
    const application = card.data.applications.find(
      (item) => item.id === this.applicationId,
    );
    if (
      !application ||
      application.version !== this.openedVersion ||
      !(this.action === 'FORCE_MOVE'
        ? application.forceTargets?.length
        : application.actions.some((item) => item.action === this.action))
    )
      this.dispose('stale');
  }
  readonly snapshot = () => this.failure;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    const cache = this.client.getQueryCache();
    const hash = hashKey(queryKeys.candidate(this.candidateId));
    const stop = cache.subscribe((event) => {
      if (event.query.queryHash === hash && event.query === cache.get(hash))
        this.scan();
    });
    this.scan();
    return () => {
      stop();
      this.listeners.delete(listener);
    };
  };
  capture() {
    const generation = this.generation;
    return {
      isCurrent: () => this.failure === null && generation === this.generation,
    };
  }
}

export function usePipelineLifetime(
  candidateId: string,
  applicationId: string,
  openedVersion: number,
  action: ApplicationActionCode | 'FORCE_MOVE',
) {
  const client = useQueryClient();
  const [lifetime] = useState(
    () =>
      new PipelineLifetime(
        client,
        candidateId,
        applicationId,
        openedVersion,
        action,
      ),
  );
  const failure = useSyncExternalStore(
    lifetime.subscribe,
    lifetime.snapshot,
    lifetime.snapshot,
  );
  return {
    failure,
    retire: lifetime.dispose,
    capture: () => lifetime.capture(),
  };
}
