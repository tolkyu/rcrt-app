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

type Closed = {
  reason: 'read' | 'scope' | 'session';
  clearFailed: boolean;
  refreshFailed: boolean;
  refreshRequested: boolean;
};
export type CandidateCardAccessState =
  | { kind: 'checking'; card: 'pending' | 'error' }
  | { kind: 'readable' }
  | ({ kind: 'unavailable' } & Pick<
      Closed,
      'reason' | 'clearFailed' | 'refreshFailed'
    >);
interface ReadOptions {
  grants: Me['grants'];
  readKeys: readonly QueryKey[];
  readIdentity?: string;
  clearLocal: () => void | Promise<void>;
  refresh: () => void | Promise<void>;
}
type Options = ReadOptions & { candidateId: string };
const closedClients = new WeakMap<QueryClient, Map<string, Closed>>();
const grantStamp = (grants: Me['grants']) =>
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
const readStamp = (options: ReadOptions) =>
  JSON.stringify([
    options.readKeys.map(hashKey).sort(),
    options.readIdentity ?? '',
  ]);
const denialOf = (error: unknown): Closed['reason'] | null =>
  error instanceof ApiError &&
  (isSessionLoss(error) ||
    error.status === 403 ||
    error.status === 404 ||
    error.code === 'MFA_REQUIRED')
    ? isSessionLoss(error)
      ? 'session'
      : 'read'
    : null;

const actorStamp = (value: unknown): string | null => {
  if (
    !value ||
    typeof value !== 'object' ||
    !('user' in value) ||
    !value.user ||
    typeof value.user !== 'object' ||
    !('id' in value.user) ||
    typeof value.user.id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.user.id,
    ) ||
    !('grants' in value) ||
    !Array.isArray(value.grants)
  )
    return null;
  const grants: Me['grants'] = [];
  for (const grant of value.grants) {
    if (
      !grant ||
      typeof grant !== 'object' ||
      typeof grant.permission !== 'string' ||
      typeof grant.scope !== 'string' ||
      ![
        'GLOBAL',
        'VERTICAL',
        'VERTICAL_FROM_STAGE',
        'OWN',
        'OWN_INITIATED_NEW',
        'ASSIGNED',
        'UNASSIGNED_OPEN',
        'SUBMITTED_TO_ME',
      ].includes(grant.scope) ||
      !(grant.stage === null || typeof grant.stage === 'string') ||
      !(
        grant.verticalIds === null ||
        (Array.isArray(grant.verticalIds) &&
          grant.verticalIds.every((id: unknown) => typeof id === 'string'))
      )
    )
      return null;
    grants.push(grant);
  }
  return JSON.stringify([value.user.id, grantStamp(grants)]);
};

class ReadScope {
  private active = false;
  private generation = 0;
  private desired = '';
  private committed = '';
  private grants: string | null = null;
  private options: ReadOptions | null = null;
  private closed: Closed | undefined;
  private cleared = false;
  private purging = false;
  private stop: (() => void) | undefined;
  private listeners = new Set<() => void>();
  private state: CandidateCardAccessState = {
    kind: 'checking',
    card: 'pending',
  };
  private keys: readonly QueryKey[] = [];
  private meStamp: string | null = null;
  private readonly id: string;
  constructor(
    readonly client: QueryClient,
    readonly root: QueryKey,
  ) {
    this.id = hashKey(root);
    this.closed = closedClients.get(client)?.get(this.id);
    if (this.closed) this.state = { kind: 'unavailable', ...this.closed };
    const me = client.getQueryData<Me>(queryKeys.me());
    this.meStamp = actorStamp(me);
  }
  readonly snapshot = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  prepare(stamp: string) {
    if (stamp !== this.desired) {
      this.desired = stamp;
      this.generation += 1;
    }
  }
  readonly enabled = () =>
    this.active &&
    !this.closed &&
    !closedClients.get(this.client)?.has(this.id) &&
    this.desired === this.committed;
  capture(stamp: string) {
    const generation = this.generation;
    return {
      isCurrent: () =>
        this.enabled() &&
        this.generation === generation &&
        stamp === this.committed,
    };
  }
  captureMutation(stamp: string) {
    const active = this.capture(stamp);
    const cache = this.client.getQueryCache();
    const meKey = hashKey(queryKeys.me());
    const baseline = actorStamp(this.client.getQueryData(queryKeys.me()));
    let retired = !active.isCurrent() || baseline === null;
    let disposed = false;
    const scan = () => {
      if (disposed || retired) return;
      const me = this.client.getQueryState(queryKeys.me());
      if (
        !me ||
        me.status === 'error' ||
        actorStamp(me.data) !== baseline ||
        this.closed ||
        closedClients.get(this.client)?.has(this.id)
      ) {
        retired = true;
        return;
      }
      for (const query of cache.findAll({ queryKey: this.root })) {
        if (query.state.status === 'error' && denialOf(query.state.error)) {
          retired = true;
          return;
        }
      }
    };
    const stop = cache.subscribe((event) => {
      if (disposed || retired) return;
      if (
        event.type === 'updated' &&
        cache.get(event.query.queryHash) !== event.query
      )
        return;
      if (isSessionLoss(event.query.state.error)) retired = true;
      if (event.query.queryHash === meKey || this.owned(event.query.queryKey))
        scan();
    });
    scan();
    return {
      isCurrent: () => {
        scan();
        return !disposed && !retired && active.isCurrent();
      },
      canPublish: () => {
        scan();
        return !disposed && !retired;
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        stop();
      },
    };
  }
  private update(state: CandidateCardAccessState, force = false) {
    if (!force && JSON.stringify(state) === JSON.stringify(this.state)) return;
    this.state = state;
    for (const listener of this.listeners) listener();
  }
  private owned(key: QueryKey) {
    return this.root.every((part, index) => key[index] === part);
  }
  private purge(keys?: readonly QueryKey[]) {
    if (this.purging) return;
    this.purging = true;
    try {
      const cache = this.client.getQueryCache();
      const hashes = keys && new Set(keys.map(hashKey));
      for (const query of cache.findAll({ queryKey: this.root })) {
        if (hashes && !hashes.has(query.queryHash)) continue;
        query.destroy();
        query.setState({
          data: undefined,
          dataUpdatedAt: 0,
          error: this.closed
            ? new ApiError(403, 'CANDIDATE_READ_CLOSED')
            : null,
          status: this.closed ? 'error' : 'pending',
          fetchStatus: 'idle',
          isInvalidated: true,
        });
        cache.remove(query);
      }
    } finally {
      this.purging = false;
    }
  }
  private publishClosed() {
    if (this.closed)
      this.update({
        kind: 'unavailable',
        reason: this.closed.reason,
        clearFailed: this.closed.clearFailed,
        refreshFailed: this.closed.refreshFailed,
      });
  }
  private deny(reason: Closed['reason']) {
    if (this.closed) return;
    const records = closedClients.get(this.client) ?? new Map<string, Closed>();
    closedClients.set(this.client, records);
    this.closed = records.get(this.id) ?? {
      reason,
      clearFailed: false,
      refreshFailed: false,
      refreshRequested: false,
    };
    records.set(this.id, this.closed);
    this.generation += 1;
    this.publishClosed();
    this.purge();
    this.clear();
    const closed = this.closed;
    if (closed.refreshRequested) return;
    closed.refreshRequested = true;
    queueMicrotask(() => {
      if (denialReloadStarted(this.client)) return;
      Promise.resolve()
        .then(() => {
          if (this.active && !denialReloadStarted(this.client))
            return this.options?.refresh();
        })
        .catch(() => {
          closed.refreshFailed = true;
          this.publishClosed();
        });
    });
  }
  private clear() {
    if (this.cleared) return;
    this.cleared = true;
    const failed = () => {
      if (this.closed) this.closed.clearFailed = true;
      this.publishClosed();
    };
    try {
      Promise.resolve(this.options?.clearLocal()).catch(failed);
    } catch {
      failed();
    }
  }
  private scan() {
    if (!this.active || this.purging) return;
    this.closed ??= closedClients.get(this.client)?.get(this.id);
    if (this.closed) {
      this.purge();
      this.publishClosed();
      return;
    }
    const meState = this.client.getQueryState<Me>(queryKeys.me());
    const meDenial = denialOf(meState?.error);
    if (meDenial) {
      this.deny(meDenial);
      return;
    }
    const me = meState?.data;
    const stamp = actorStamp(me);
    if (
      (this.meStamp !== null && stamp !== this.meStamp) ||
      (stamp &&
        me &&
        this.grants !== null &&
        grantStamp(me.grants) !== this.grants)
    ) {
      this.deny('scope');
      return;
    }
    if (stamp) this.meStamp = stamp;
    for (const query of this.client
      .getQueryCache()
      .findAll({ queryKey: this.root })) {
      const reason =
        query.state.status === 'error' && denialOf(query.state.error);
      if (reason) {
        this.deny(reason);
        return;
      }
    }
    if (!this.enabled()) return;
    const primary = this.options?.readKeys[0];
    const card = primary && this.client.getQueryState(primary);
    this.update(
      card?.data !== undefined
        ? { kind: 'readable' }
        : {
            kind: 'checking',
            card: card?.status === 'error' ? 'error' : 'pending',
          },
    );
  }
  configure(options: ReadOptions, grants: string, stamp: string) {
    const previous = this.options;
    this.options = options;
    if (this.grants === null) this.grants = grants;
    if (this.grants !== grants) {
      this.deny('scope');
      return;
    }
    if (this.closed) {
      this.clear();
      this.purge();
      return;
    }
    if (this.committed !== stamp) {
      const next = new Set(options.readKeys.map(hashKey));
      this.purge(
        previous?.readIdentity !== options.readIdentity
          ? this.keys
          : this.keys.filter((key) => !next.has(hashKey(key))),
      );
      this.keys = options.readKeys.filter((key) => this.owned(key));
      this.committed = stamp;
      this.update({ kind: 'checking', card: 'pending' }, true);
    }
    this.scan();
  }
  activate() {
    this.active = true;
    this.stop = this.client.getQueryCache().subscribe((event) => {
      if (isSessionLoss(event.query.state.error)) {
        this.deny('session');
        return;
      }
      if (event.query.queryKey[0] === queryKeys.me()[0]) {
        this.scan();
        return;
      }
      if (!this.owned(event.query.queryKey) || this.purging) return;
      if (
        event.type === 'updated' &&
        event.query !== this.client.getQueryCache().get(event.query.queryHash)
      )
        return;
      this.scan();
    });
    this.scan();
  }
  close() {
    this.active = false;
    this.generation += 1;
    this.stop?.();
    this.purge();
  }
  grantsChanged(grants: string) {
    return this.grants !== null && this.grants !== grants;
  }
  matches(stamp: string) {
    return this.committed === stamp;
  }
}

export function closeDeletedCandidateRead(
  client: QueryClient,
  candidateId: string,
) {
  const records = closedClients.get(client) ?? new Map<string, Closed>();
  closedClients.set(client, records);
  records.set(hashKey(queryKeys.candidate(candidateId)), {
    reason: 'read',
    clearFailed: false,
    refreshFailed: false,
    refreshRequested: true,
  });
}

export function useCandidateCardAccess(options: Options) {
  return useReadAccess(
    queryKeys.candidate(options.candidateId.toLowerCase()),
    options,
  );
}

export function useReadAccess(root: QueryKey, options: ReadOptions) {
  const client = useQueryClient();
  const rootHash = hashKey(root);
  const scope = useMemo(
    () => new ReadScope(client, JSON.parse(rootHash) as QueryKey),
    [client, rootHash],
  );
  const grants = grantStamp(options.grants);
  const reads = readStamp(options);
  const stamp = JSON.stringify([grants, reads]);
  scope.prepare(stamp);
  const snapshot = useSyncExternalStore(
    scope.subscribe,
    scope.snapshot,
    scope.snapshot,
  );
  const changed = scope.grantsChanged(grants);
  useLayoutEffect(() => {
    scope.configure(options, grants, stamp);
  });
  useLayoutEffect(() => {
    scope.activate();
    return () => scope.close();
  }, [scope]);
  const state: CandidateCardAccessState =
    snapshot.kind === 'unavailable'
      ? snapshot
      : changed
        ? {
            kind: 'unavailable',
            reason: 'scope',
            clearFailed: false,
            refreshFailed: false,
          }
        : !scope.matches(stamp)
          ? { kind: 'checking', card: 'pending' }
          : snapshot;
  return {
    state,
    enabled: scope.enabled,
    capture: () => scope.capture(stamp),
    captureMutation: () => scope.captureMutation(stamp),
  };
}
