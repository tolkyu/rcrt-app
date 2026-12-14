'use client';

import {
  hashKey,
  useQueryClient,
  type QueryCacheNotifyEvent,
  type QueryClient,
} from '@tanstack/react-query';
import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import { recheckDetail } from '@/lib/denial-log';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import type { DeleteFailure } from '@/lib/vacancy-delete';

export type DeleteDenial =
  Extract<DeleteFailure, 'forbidden' | 'gone' | 'mfaRequired'> | 'revoked';

export function denialOf(error: unknown): DeleteDenial | null {
  if (!(error instanceof ApiError)) return null;
  if (isSessionLoss(error)) return 'revoked';
  if (error.code === 'MFA_REQUIRED') return 'mfaRequired';
  if (error.status === 403) return 'forbidden';
  return error.status === 404 ? 'gone' : null;
}

const actorOf = (me: Me | undefined) =>
  me
    ? JSON.stringify([
        me.user.id,
        me.mfaRequired,
        me.grants
          .map((grant) =>
            JSON.stringify([
              grant.permission,
              grant.scope,
              grant.stage,
              grant.verticalIds && [...grant.verticalIds].sort(),
            ]),
          )
          .sort(),
      ])
    : null;

class PreviewAccess {
  private denial: DeleteDenial | null = null;
  private actor: string | null = null;
  private listeners = new Set<() => void>();
  private clearLocal: () => void = () => undefined;

  constructor(
    private readonly client: QueryClient,
    private readonly vacancyId: string,
  ) {}

  readonly snapshot = () => this.denial;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly deny = (denial: DeleteDenial) => {
    if (this.denial) return;
    this.denial = denial;
    this.dropPreview();
    this.clearLocal();
    for (const listener of this.listeners) listener();
  };

  private dropPreview() {
    const cache = this.client.getQueryCache();
    const queryKey = queryKeys.vacancyDeletePreview(this.vacancyId);
    for (const query of cache.findAll({ queryKey, exact: true })) {
      query.destroy();
      query.setState({
        data: undefined,
        dataUpdatedAt: 0,
        error: null,
        status: 'pending',
        fetchStatus: 'idle',
      });
      cache.remove(query);
    }
  }

  private checkActor() {
    const next = actorOf(this.client.getQueryData<Me>(queryKeys.me()));
    if (next === null) return;
    if (this.actor !== null && this.actor !== next) this.deny('revoked');
    this.actor = next;
  }

  private readonly read = ({ query }: QueryCacheNotifyEvent) => {
    const { error } = query.state;
    if (isSessionLoss(error)) {
      this.deny('revoked');
      return;
    }
    if (query.queryKey[0] === queryKeys.me()[0]) {
      if (denialOf(error)) this.deny('revoked');
      else this.checkActor();
      return;
    }
    const preview = queryKeys.vacancyDeletePreview(this.vacancyId);
    if (query.queryHash !== hashKey(preview)) return;
    const denial = denialOf(error);
    if (!denial || this.denial) return;
    this.deny(denial);
    if (denial === 'gone') void recheckDetail(this.client, this.vacancyId);
  };

  activate(clearLocal: () => void) {
    this.clearLocal = clearLocal;
    this.checkActor();
    return this.client.getQueryCache().subscribe(this.read);
  }
}

export function useDeletePreviewAccess(
  vacancyId: string,
  clearLocal: () => void,
) {
  const client = useQueryClient();
  const access = useMemo(
    () => new PreviewAccess(client, vacancyId),
    [client, vacancyId],
  );
  const denial = useSyncExternalStore(
    access.subscribe,
    access.snapshot,
    access.snapshot,
  );
  useLayoutEffect(() => access.activate(clearLocal), [access, clearLocal]);
  return { denial, deny: access.deny, current: access.snapshot };
}
