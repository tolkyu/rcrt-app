'use client';

import {
  hashKey,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import { denialReloadStarted } from '@/lib/denial-log';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';

type Denial = {
  readonly reason: 'session' | 'read' | 'scope';
  readonly code: string;
};
export type CandidatesAccessState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'readable' }
  | ({
      readonly kind: 'unavailable';
      readonly refreshFailed: boolean;
      readonly clearFailed: boolean;
    } & Denial);
export interface CandidatesAccessGeneration {
  readonly isCurrent: () => boolean;
}

interface Options {
  readonly grants: Me['grants'];
  readonly readKeys: readonly QueryKey[];
  readonly lifetime?: number;
  readonly clearLocal: () => void;
  readonly refresh: () => void | Promise<void>;
}

const grantStamp = (grants: Options['grants']) =>
  JSON.stringify(
    grants
      .map((grant) =>
        JSON.stringify({
          permission: grant.permission,
          scope: grant.scope,
          stage: grant.stage,
          verticalIds:
            grant.verticalIds === null ? null : [...grant.verticalIds].sort(),
        }),
      )
      .sort(),
  );
const readsStamp = (keys: readonly QueryKey[], lifetime = 0) =>
  JSON.stringify([keys.map(hashKey).sort(), lifetime]);
const denialOf = (error: unknown): Denial | null =>
  error instanceof ApiError &&
  (isSessionLoss(error) ||
    error.status === 403 ||
    error.status === 404 ||
    error.code === 'MFA_REQUIRED')
    ? { reason: isSessionLoss(error) ? 'session' : 'read', code: error.code }
    : null;

class CandidateAccessScope {
  private active = true;
  private paused = false;
  private generation = 0;
  private terminal: Denial | null = null;
  private clearFailed = false;
  private stop: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private gate: { state: CandidatesAccessState; generation: number } = {
    state: { kind: 'checking' },
    generation: 0,
  };
  private options: Options | null = null;
  private readKeys: readonly QueryKey[] = [];
  private lifetime = 0;
  grants: string | null = null;
  reads = readsStamp([]);
  constructor(readonly client: QueryClient) {}
  readonly snapshot = () => this.gate;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly enabled = () =>
    this.active && this.options !== null && !this.terminal && !this.paused;
  readonly capture = (): CandidatesAccessGeneration => {
    const generation = this.generation;
    return {
      isCurrent: () => this.enabled() && this.generation === generation,
    };
  };
  private update(state: CandidatesAccessState) {
    if (
      JSON.stringify(state) === JSON.stringify(this.gate.state) &&
      this.gate.generation === this.generation
    )
      return;
    this.gate = { state, generation: this.generation };
    for (const listener of this.listeners) listener();
  }
  private purge(removeActive: boolean, keys?: readonly QueryKey[]) {
    const cache = this.client.getQueryCache();
    const wanted = keys && new Set(keys.map(hashKey));
    for (const query of cache.findAll({
      queryKey: queryKeys.candidatesAll(),
    })) {
      if (wanted && !wanted.has(query.queryHash)) continue;
      query.destroy();
      query.setState({
        data: undefined,
        dataUpdatedAt: 0,
        error: new ApiError(
          403,
          this.terminal?.code ?? 'CANDIDATE_READ_CLOSED',
        ),
        status: 'error',
        fetchStatus: 'idle',
        isInvalidated: true,
      });
      if (removeActive || !query.getObserversCount()) cache.remove(query);
    }
  }
  private scan() {
    if (!this.enabled()) return;
    const cache = this.client.getQueryCache();
    for (const query of cache.findAll({
      queryKey: queryKeys.candidatesAll(),
    })) {
      const denied =
        query.state.status === 'error' && denialOf(query.state.error);
      if (denied) {
        this.deny(denied);
        return;
      }
    }
    const readable =
      this.readKeys.length > 0 &&
      this.readKeys.every(
        (key) => this.client.getQueryState(key)?.status === 'success',
      );
    this.update({ kind: readable ? 'readable' : 'checking' });
  }
  configure(options: Options, grants: string) {
    this.options = options;
    if (this.grants === null) this.grants = grants;
    if (grants !== this.grants) {
      this.deny({ reason: 'scope', code: 'CANDIDATE_SCOPE_CHANGED' });
      return;
    }
    const lifetime = options.lifetime ?? 0;
    const stamp = readsStamp(options.readKeys, lifetime);
    if (stamp === this.reads || this.terminal) return;
    this.paused = true;
    this.generation += 1;
    this.update({ kind: 'checking' });
    const next = new Set(options.readKeys.map(hashKey));
    this.purge(
      true,
      lifetime === this.lifetime
        ? this.readKeys.filter((key) => !next.has(hashKey(key)))
        : this.readKeys,
    );
    this.readKeys = options.readKeys;
    this.lifetime = lifetime;
    this.reads = stamp;
    this.paused = false;
    this.scan();
  }
  private deny(denial: Denial) {
    if (!this.active || this.terminal) return;
    this.terminal = denial;
    this.generation += 1;
    this.update({
      kind: 'unavailable',
      ...denial,
      refreshFailed: false,
      clearFailed: false,
    });
    try {
      this.options?.clearLocal();
    } catch {
      this.clearFailed = true;
    }
    this.purge(false);
    if (this.clearFailed)
      this.update({
        kind: 'unavailable',
        ...denial,
        refreshFailed: false,
        clearFailed: true,
      });
    queueMicrotask(() => {
      if (
        !this.active ||
        (denial.reason === 'session' && denialReloadStarted(this.client))
      )
        return;
      Promise.resolve()
        .then(() => {
          if (this.active) return this.options?.refresh();
        })
        .catch(() => {
          if (this.active)
            this.update({
              kind: 'unavailable',
              ...denial,
              refreshFailed: true,
              clearFailed: this.clearFailed,
            });
        });
    });
  }
  activate() {
    this.active = true;
    const cache = this.client.getQueryCache();
    this.stop = cache.subscribe((event) => {
      if (event.query.queryKey[0] !== queryKeys.candidatesAll()[0]) return;
      if (event.type === 'added' && this.terminal) {
        this.purge(false);
        return;
      }
      if (
        event.type === 'observerRemoved' &&
        this.terminal &&
        !event.query.getObserversCount()
      ) {
        cache.remove(event.query);
        return;
      }
      if (event.type !== 'updated' && event.type !== 'removed') return;
      if (
        event.type === 'updated' &&
        event.query !== cache.get(event.query.queryHash)
      )
        return;
      if (this.terminal && event.query.state.data !== undefined) {
        this.purge(false);
        return;
      }
      this.scan();
    });
    this.scan();
  }
  close() {
    this.active = false;
    this.generation += 1;
    this.stop?.();
    this.stop = null;
    this.purge(true);
  }
}

export function useCandidatesAccess(options: Options) {
  const client = useQueryClient();
  const grants = grantStamp(options.grants);
  const scope = useMemo(() => new CandidateAccessScope(client), [client]);
  const snapshot = useSyncExternalStore(
    scope.subscribe,
    scope.snapshot,
    scope.snapshot,
  );
  const changed = scope.grants !== null && grants !== scope.grants;
  const sameReads =
    readsStamp(options.readKeys, options.lifetime ?? 0) === scope.reads;
  useLayoutEffect(() => {
    scope.configure(options, grants);
  });
  useLayoutEffect(() => {
    scope.activate();
    return () => scope.close();
  }, [scope]);
  const state: CandidatesAccessState =
    snapshot.state.kind === 'unavailable'
      ? snapshot.state
      : changed
        ? {
            kind: 'unavailable',
            reason: 'scope',
            code: 'CANDIDATE_SCOPE_CHANGED',
            refreshFailed: false,
            clearFailed: false,
          }
        : !sameReads
          ? { kind: 'checking' }
          : snapshot.state;
  return {
    state,
    enabled: () => !changed && sameReads && scope.enabled(),
    capture: scope.capture,
  };
}
