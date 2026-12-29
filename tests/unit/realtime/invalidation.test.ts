import {
  InfiniteQueryObserver,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@/lib/query-keys';
import type { ChangeEvent } from '@/lib/realtime-events';
import { applyChanges } from '@/lib/realtime-invalidation';

const ID = '3f1c5c0e-7f55-4a54-9d0a-0d6f9c8b1a11';

const event = (entityType: string): ChangeEvent => ({
  entityType,
  entityId: ID,
  verticalId: null,
  kind: 'updated',
  mutationId: null,
  at: '2026-12-23T10:00:00.000Z',
});

describe('applying a change burst to the cache [ADR-007]', () => {
  it('sends one request for a query that several filters match', async () => {
    const client = new QueryClient();
    const queryFn = vi.fn(async () => 'rows');
    const stop = new QueryObserver(client, {
      queryKey: queryKeys.vacancyApplications(ID, 'active'),
      queryFn,
    }).subscribe(() => {});
    await vi.waitFor(() => expect(client.isFetching()).toBe(0));
    queryFn.mockClear();
    await applyChanges(client, [
      event('application'),
      event('candidate'),
      event('vacancy'),
    ]);
    expect(queryFn).toHaveBeenCalledTimes(1);
    stop();
  });

  it('lets a running next page finish and then reads the list again', async () => {
    const client = new QueryClient();
    const waiting: (() => void)[] = [];
    const calls: { page: number; signal: AbortSignal }[] = [];
    let hold = false;
    const observer = new InfiniteQueryObserver(client, {
      queryKey: queryKeys.candidateSearch({}, 'hash'),
      initialPageParam: 0,
      getNextPageParam: (_last: number, pages: number[]) => pages.length,
      queryFn: async ({ pageParam, signal }) => {
        calls.push({ page: pageParam, signal });
        if (hold) await new Promise<void>((done) => waiting.push(done));
        return pageParam;
      },
    });
    const stop = observer.subscribe(() => {});
    await vi.waitFor(() => expect(client.isFetching()).toBe(0));
    calls.length = 0;
    hold = true;
    const next = observer.fetchNextPage();
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    const applied = applyChanges(client, [event('candidate')]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.signal.aborted).toBe(false);
    hold = false;
    waiting[0]!();
    await Promise.all([next, applied]);
    expect(calls.map((call) => call.page)).toEqual([1, 0, 1]);
    expect(observer.getCurrentResult().data?.pages).toEqual([0, 1]);
    stop();
  });

  it('does nothing for an unknown entity', async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await applyChanges(client, [event('notification')]);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe('a comment change [ADR-027 §7]', () => {
  it('reads the comments of the application, every history feed and my tasks again', async () => {
    const client = new QueryClient();
    const other = '9a1d2f34-1111-4222-8333-444455556666';
    const watched = [
      queryKeys.comments(ID),
      queryKeys.candidateHistory(other, 'all'),
      queryKeys.tasksMe(),
    ] as const;
    const untouched = [
      queryKeys.comments(other),
      queryKeys.candidate(other),
      queryKeys.privateNotes(other),
    ] as const;
    for (const queryKey of [...watched, ...untouched])
      client.setQueryData(queryKey, 'cached');
    await applyChanges(client, [event('comment')]);
    for (const queryKey of watched)
      expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
    for (const queryKey of untouched)
      expect(client.getQueryState(queryKey)?.isInvalidated).toBe(false);
  });
});

describe('a vacancy change and the bonus requests [BONUS-17]', () => {
  it('reads the request queue, the positions and the vacancy bonus again', async () => {
    const client = new QueryClient();
    const watched = [
      queryKeys.bonusRequests('decide'),
      queryKeys.bonusRequests('request'),
      queryKeys.bonusPositions(),
      queryKeys.vacancyBonus(ID, null),
      queryKeys.tasksMe(),
    ] as const;
    for (const queryKey of watched) client.setQueryData(queryKey, 'cached');
    await applyChanges(client, [event('vacancy')]);
    for (const queryKey of watched)
      expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
  });

  it('fetches nothing for a request query that is not on screen', async () => {
    const client = new QueryClient();
    const queryFn = vi.fn(async () => 'rows');
    await client.prefetchQuery({
      queryKey: queryKeys.bonusRequests('decide'),
      queryFn,
    });
    queryFn.mockClear();
    await applyChanges(client, [event('vacancy')]);
    expect(queryFn).not.toHaveBeenCalled();
  });
});
