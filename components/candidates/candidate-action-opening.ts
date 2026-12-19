import { hashKey, type QueryClient } from '@tanstack/react-query';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

type OpeningFacts = {
  candidateId: string;
  version: number;
  token: string;
  allowed: boolean;
  formerEmployee: boolean | undefined;
  createdAt?: string | undefined;
};
export type CandidateActionOpening = {
  [Mode in 'set' | 'clear' | 'merge']: OpeningFacts & { mode: Mode };
}['set' | 'clear' | 'merge'];
export type CandidateActionFailure =
  'stale' | 'gone' | 'forbidden' | 'mfaRequired';

export class CandidateActionHistory {
  private failure: CandidateActionFailure | null = null;
  private generation = 0;
  private active = false;
  private disposed = false;
  private stop: (() => void) | undefined;
  private listeners = new Set<() => void>();
  constructor(
    private client: QueryClient,
    readonly opening: CandidateActionOpening,
    observe = true,
  ) {
    if (observe) this.start();
    else this.scan();
  }
  readonly retire = (failure: CandidateActionFailure) => {
    if (this.failure !== null || this.disposed) return;
    this.failure = failure;
    this.generation += 1;
    for (const listener of this.listeners) listener();
  };
  private scan() {
    if (this.disposed || this.failure !== null) return;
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
    const data: unknown = state.data;
    if (!data || typeof data !== 'object') {
      this.retire('stale');
      return;
    }
    const id = 'id' in data ? data.id : undefined;
    const version = 'version' in data ? data.version : undefined;
    const former = 'formerEmployee' in data ? data.formerEmployee : undefined;
    const created = 'createdAt' in data ? data.createdAt : undefined;
    if (
      this.opening.mode === 'merge' &&
      (typeof created !== 'string' ||
        !this.opening.createdAt ||
        !Number.isFinite(Date.parse(created)) ||
        Date.parse(created) !== Date.parse(this.opening.createdAt))
    ) {
      this.retire('stale');
      return;
    }
    const allowed =
      this.opening.mode === 'merge'
        ? 'canMerge' in data
          ? data.canMerge
          : undefined
        : this.opening.mode === 'set'
          ? 'canSetFormerEmployee' in data
            ? data.canSetFormerEmployee
            : undefined
          : 'canClearFormerEmployee' in data
            ? data.canClearFormerEmployee
            : undefined;
    if (
      typeof id !== 'string' ||
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      typeof allowed !== 'boolean' ||
      (former !== undefined && typeof former !== 'boolean') ||
      id.toLowerCase() !== this.opening.candidateId.toLowerCase() ||
      version !== this.opening.version ||
      !allowed ||
      allowed !== this.opening.allowed ||
      former !== this.opening.formerEmployee
    )
      this.retire('stale');
  }
  start() {
    if (this.disposed || this.stop) return;
    this.active = true;
    const cache = this.client.getQueryCache();
    const hash = hashKey(queryKeys.candidate(this.opening.candidateId));
    this.stop = cache.subscribe((event) => {
      if (event.query.queryHash === hash && event.query === cache.get(hash))
        this.scan();
    });
    this.scan();
  }
  pause() {
    this.active = false;
    this.generation += 1;
    this.stop?.();
    this.stop = undefined;
  }
  dispose() {
    this.pause();
    this.disposed = true;
    this.listeners.clear();
  }
  readonly snapshot = () => this.failure;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  capture() {
    const generation = this.generation;
    return {
      isCurrent: () =>
        this.active &&
        !this.disposed &&
        this.failure === null &&
        generation === this.generation,
    };
  }
}
