'use client';

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { SearchGeneration } from '@/lib/queries/global-search';
import type { Me } from '@/lib/schemas/me';

const stampOf = (grants: Me['grants']) =>
  JSON.stringify(
    grants
      .map((grant) =>
        JSON.stringify({
          ...grant,
          verticalIds: grant.verticalIds && [...grant.verticalIds].sort(),
        }),
      )
      .sort(),
  );
const meStampOf = (me: Me | undefined) =>
  JSON.stringify([me?.user.id ?? null, stampOf(me?.grants ?? [])]);
const denied = (error: unknown) =>
  error instanceof ApiError &&
  ([403, 404].includes(error.status) ||
    error.code === 'MFA_REQUIRED' ||
    isSessionLoss(error));

class SearchAccess {
  private state = { open: true, generation: 0 };
  private listeners = new Set<() => void>();
  private active = true;
  private sessionEnded = false;
  private meStamp: string;
  private lifetime = 0;
  private stop: (() => void) | undefined;
  private refreshing = false;
  private refresh: (() => void) | undefined;
  private onClose: (() => void) | undefined;
  stamp: string | null = null;

  constructor(private readonly client: QueryClient) {
    this.meStamp = meStampOf(client.getQueryData<Me>(queryKeys.me()));
  }
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(open: boolean) {
    this.state = { open, generation: this.state.generation + 1 };
    for (const listener of this.listeners) listener();
  }
  close = () => {
    this.publish(false);
    for (const query of this.client
      .getQueryCache()
      .findAll({ queryKey: ['global-search'] })) {
      query.destroy();
      query.setState({
        data: undefined,
        dataUpdatedAt: 0,
        error: null,
        status: 'pending',
        fetchStatus: 'idle',
      });
      this.client.getQueryCache().remove(query);
    }
  };
  finish = () => {
    this.close();
    this.onClose?.();
  };
  capture = (lifetime: number): SearchGeneration => {
    const id = this.state.generation;
    return {
      id,
      isCurrent: () =>
        this.active &&
        this.state.open &&
        id === this.state.generation &&
        lifetime === this.lifetime,
    };
  };
  configure(
    stamp: string,
    refresh: () => void,
    onClose: () => void,
    lifetime: number,
  ) {
    this.refresh = refresh;
    this.onClose = onClose;
    this.lifetime = lifetime;
    if (stamp === this.stamp) return;
    if (this.stamp !== null) this.close();
    this.stamp = stamp;
  }
  private revoke(session: boolean) {
    if (session) this.sessionEnded = true;
    if (!this.state.open) return;
    this.finish();
    if (session || this.refreshing) return;
    this.refreshing = true;
    queueMicrotask(() => {
      this.refreshing = false;
      if (!this.sessionEnded) this.refresh?.();
    });
  }
  activate() {
    if (!this.active) this.publish(true);
    this.active = true;
    this.stop = this.client.getQueryCache().subscribe((event) => {
      const root = event.query.queryKey[0];
      const error = event.query.state.error;
      if (isSessionLoss(error)) {
        this.revoke(true);
        return;
      }
      if (
        (root === 'global-search' || root === queryKeys.me()[0]) &&
        denied(error)
      )
        this.revoke(false);
      if (root !== queryKeys.me()[0]) return;
      const me = this.client.getQueryData<Me>(queryKeys.me());
      if (!me) return;
      const stamp = meStampOf(me);
      if (stamp === this.meStamp) return;
      this.meStamp = stamp;
      this.revoke(false);
    });
    const error = this.client.getQueryState(queryKeys.me())?.error;
    if (denied(error)) this.revoke(isSessionLoss(error));
  }
  dispose() {
    this.active = false;
    this.stop?.();
    this.close();
  }
}

export function useGlobalSearchAccess(
  grants: Me['grants'],
  onClose: () => void,
  lifetime: number,
) {
  const client = useQueryClient();
  const router = useRouter();
  const scope = useMemo(() => new SearchAccess(client), [client]);
  const state = useSyncExternalStore(
    scope.subscribe,
    scope.snapshot,
    scope.snapshot,
  );
  const stamp = stampOf(grants);
  const changed = scope.stamp !== null && stamp !== scope.stamp;
  useLayoutEffect(() => {
    scope.configure(stamp, router.refresh, onClose, lifetime);
  });
  useLayoutEffect(() => {
    scope.activate();
    return () => scope.dispose();
  }, [scope]);
  return {
    close: scope.finish,
    readable: state.open && !changed,
    generation: scope.capture(lifetime),
  };
}
