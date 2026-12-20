'use client';

import { captureCandidateMutation } from './candidate-mutation-capture';
import { hashKey, type QueryClient } from '@tanstack/react-query';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import type { CandidateActionAuthority } from './use-candidate-action-lifetime';
import type { CandidateActionFailure } from './candidate-action-opening';

type Facts = Readonly<{
  id: string;
  version: number;
  canMerge: true;
  createdAt: string;
}>;
export type MergeSelectionState =
  | { kind: 'empty'; token: string }
  | { kind: 'pending'; token: string; id: string }
  | { kind: 'ready'; token: string; id: string; facts: Facts }
  | {
      kind: 'retired';
      token: string;
      id: string;
      failure: CandidateActionFailure;
    };

export class MergeSelectionLifetime {
  private state: MergeSelectionState = { kind: 'empty', token: '' };
  private stop: (() => void) | undefined;
  private authority:
    ReturnType<CandidateActionAuthority['captureMutation']> | undefined;
  private listeners = new Set<() => void>();
  constructor(
    private client: QueryClient,
    private access: CandidateActionAuthority,
  ) {}
  readonly snapshot = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(state: MergeSelectionState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
  retire(failure: CandidateActionFailure, token = this.state.token) {
    const state = this.state;
    if (
      token !== state.token ||
      state.kind === 'empty' ||
      state.kind === 'retired'
    )
      return;
    this.update({ kind: 'retired', token, id: state.id, failure });
  }
  private scan(token: string) {
    const state = this.state;
    if (
      state.token !== token ||
      state.kind === 'empty' ||
      state.kind === 'retired'
    )
      return;
    const selected = this.client.getQueryState(queryKeys.candidate(state.id));
    const error = selected?.error;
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
        token,
      );
      return;
    }
    if (!this.authority?.isCurrent()) {
      this.retire('forbidden', token);
      return;
    }
    if (selected?.status !== 'success' || selected.data === undefined) return;
    const parsed = candidateCardSchema.safeParse(selected.data);
    if (
      !parsed.success ||
      parsed.data.id.toLowerCase() !== state.id.toLowerCase() ||
      !parsed.data.createdAt
    ) {
      this.retire('stale', token);
      return;
    }
    if (!parsed.data.canMerge) {
      this.retire('forbidden', token);
      return;
    }
    const { id, version, createdAt } = parsed.data;
    if (state.kind === 'pending')
      this.update({
        kind: 'ready',
        id: state.id,
        token,
        facts: Object.freeze({ id, version, createdAt, canMerge: true }),
      });
    else if (
      state.facts.version !== version ||
      state.facts.createdAt !== createdAt ||
      state.facts.id.toLowerCase() !== id.toLowerCase()
    )
      this.retire('stale', token);
  }
  select(id: string | null, expectedToken?: string) {
    if (expectedToken !== undefined && expectedToken !== this.state.token)
      return null;
    this.stop?.();
    this.authority?.dispose();
    this.stop = undefined;
    this.authority = undefined;
    const token = crypto.randomUUID();
    this.state =
      id === null ? { kind: 'empty', token } : { kind: 'pending', id, token };
    if (id !== null) {
      this.authority = this.access.captureMutation(captureCandidateMutation);
      const cache = this.client.getQueryCache();
      const hash = hashKey(queryKeys.candidate(id));
      this.stop = cache.subscribe((event) => {
        if (
          event.query !== cache.get(event.query.queryHash) ||
          this.state.token !== token
        )
          return;
        if (event.query.queryHash === hash) this.scan(token);
        else if (!this.authority?.isCurrent()) this.retire('forbidden', token);
      });
      this.scan(token);
    }
    if (
      this.state.token === token &&
      (this.state.kind === 'pending' || this.state.kind === 'empty')
    )
      this.update(this.state);
    return token;
  }
  capture() {
    const token = this.state.token;
    return {
      isCurrent: () => {
        this.scan(token);
        return (
          this.state.token === token &&
          this.state.kind !== 'empty' &&
          this.state.kind !== 'retired' &&
          this.authority?.isCurrent() === true
        );
      },
    };
  }
  dispose(token = this.state.token) {
    if (token !== this.state.token) return;
    this.stop?.();
    this.stop = undefined;
    this.authority?.dispose();
    this.authority = undefined;
    this.listeners.clear();
    this.state = { kind: 'empty', token: crypto.randomUUID() };
  }
}
