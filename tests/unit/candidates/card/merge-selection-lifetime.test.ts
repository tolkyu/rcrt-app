import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, StrictMode, useLayoutEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { MergeSelectionLifetime } from '@/components/candidates/use-merge-selection-lifetime';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import { meSchema } from '@/lib/schemas/me';
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const X = '11111111-1111-4111-8111-111111111111';
const Y = '22222222-2222-4222-8222-222222222222';
const card = candidateCardSchema.parse({
  id: X,
  publicNo: '1',
  version: 4,
  fullName: 'Private fixture',
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: null,
  expectedSalary: null,
  owner: { id: ID, fullName: 'Owner', isActive: true },
  lastActivityAt: '2026-11-16T08:00:00.000Z',
  photoFileId: null,
  verticalId: ID,
  canEdit: false,
  canAddToVacancy: false,
  canSubmitToPosition: false,
  canDelete: false,
  canTransfer: false,
  canSetFormerEmployee: false,
  canClearFormerEmployee: false,
  canMerge: true,
  createdAt: '2026-10-01T08:00:00.000Z',
  applications: [],
});
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  const me = meSchema.parse({
    user: { id: ID, email: 'viewer@demo', fullName: 'Viewer', timezone: 'UTC' },
    roles: [],
    grants: [
      {
        permission: 'candidate.read',
        scope: 'GLOBAL',
        stage: null,
        verticalIds: null,
      },
    ],
    mfaRequired: false,
  });
  client.setQueryData(queryKeys.me(), me);
  client.setQueryData(queryKeys.candidate(ID), { ...card, id: ID });
  const hook = renderHook(
    () => {
      const authority = useCandidateCardAccess({
        candidateId: ID,
        grants: me.grants,
        readKeys: [queryKeys.candidate(ID)],
        clearLocal: () => {},
        refresh: () => {},
      });
      return authority;
    },
    {
      wrapper: ({ children }) =>
        createElement(QueryClientProvider, { client }, children),
    },
  );
  const lifetime = new MergeSelectionLifetime(client, hook.result.current);
  return { client, me, hook, lifetime };
}
it('shows the baseline live QueryObserver has no retained transient facts', () => {
  const client = new QueryClient();
  clients.push(client);
  client.setQueryData(queryKeys.candidate(X), card);
  const observer = new QueryObserver<typeof card>(client, {
    queryKey: queryKeys.candidate(X),
    enabled: false,
  });
  const stop = observer.subscribe(() => {});
  client.setQueryData(queryKeys.candidate(X), { ...card, version: 5 });
  expect(observer.getCurrentResult().data?.version).toBe(5);
  client.setQueryData(queryKeys.candidate(X), card);
  expect(observer.getCurrentResult().data?.version).toBe(4);
  stop();
});
it('holds first response and rejects X completion after Y selection', async () => {
  const { client, lifetime } = setup();
  const xToken = lifetime.select(X);
  if (xToken === null) throw new Error('Selection rejected');
  const old = lifetime.capture();
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  const read = client.fetchQuery({
    queryKey: queryKeys.candidate(X),
    queryFn: async () => {
      await held;
      return card;
    },
  });
  expect(lifetime.snapshot().kind).toBe('pending');
  lifetime.select(Y);
  client.setQueryData(queryKeys.candidate(Y), { ...card, id: Y });
  await act(async () => {
    release();
    await read;
  });
  expect(lifetime.snapshot()).toMatchObject({ kind: 'ready', id: Y });
  expect(old.isCurrent()).toBe(false);
  expect(lifetime.select(X, xToken)).toBeNull();
  lifetime.dispose();
});
it.each(['version', 'capability', 'ordering'])(
  'keeps %s transient retirement sticky',
  (kind) => {
    const { client, lifetime } = setup();
    client.setQueryData(queryKeys.candidate(X), card);
    lifetime.select(X);
    client.setQueryData(queryKeys.candidate(X), {
      ...card,
      ...(kind === 'version'
        ? { version: 5 }
        : kind === 'capability'
          ? { canMerge: false }
          : { createdAt: '2026-09-01T08:00:00.000Z' }),
    });
    client.setQueryData(queryKeys.candidate(X), card);
    expect(lifetime.snapshot().kind).toBe('retired');
    expect(lifetime.capture().isCurrent()).toBe(false);
    lifetime.dispose();
  },
);
it('initializes once and keeps equal refresh and absent pending benign', () => {
  const { client, lifetime } = setup();
  lifetime.select(X);
  client.setQueryData(queryKeys.candidate(X), card);
  const ready = lifetime.snapshot();
  client.setQueryData(queryKeys.candidate(X), { ...card });
  client
    .getQueryCache()
    .find({ queryKey: queryKeys.candidate(X) })
    ?.setState({ status: 'pending', data: undefined });
  client.setQueryData(queryKeys.candidate(X), card);
  expect(lifetime.snapshot()).toBe(ready);
  expect(lifetime.capture().isCurrent()).toBe(true);
  expect(ready).not.toHaveProperty('fullName');
  lifetime.dispose();
});
it.each([
  [403, 'FORBIDDEN', 'forbidden'],
  [404, 'NOT_FOUND', 'gone'],
  [401, 'MFA_REQUIRED', 'mfaRequired'],
  [401, 'SESSION_EXPIRED', 'forbidden'],
] as const)('keeps %s/%s denial terminal', (status, code, failure) => {
  const { client, lifetime } = setup();
  lifetime.select(X);
  client.setQueryData(queryKeys.candidate(X), card);
  client
    .getQueryCache()
    .find({ queryKey: queryKeys.candidate(X) })
    ?.setState({ status: 'error', error: new ApiError(status, code) });
  client.setQueryData(queryKeys.candidate(X), card);
  expect(lifetime.snapshot()).toMatchObject({ kind: 'retired', failure });
  lifetime.dispose();
});
it.each(['missing', 'invalid', 'error', 'actor', 'grants'])(
  'fails closed on canonical %s me',
  (kind) => {
    const { client, me, lifetime } = setup();
    lifetime.select(X);
    act(() => {
      if (kind === 'missing')
        client.removeQueries({ queryKey: queryKeys.me() });
      if (kind === 'invalid') client.setQueryData(queryKeys.me(), { user: {} });
      if (kind === 'error')
        client
          .getQueryCache()
          .find({ queryKey: queryKeys.me() })
          ?.setState({ status: 'error', error: new Error('offline') });
      if (kind === 'actor')
        client.setQueryData(queryKeys.me(), {
          ...me,
          user: { ...me.user, id: Y },
        });
      if (kind === 'grants')
        client.setQueryData(queryKeys.me(), { ...me, grants: [] });
      client.setQueryData(queryKeys.me(), me);
      client.setQueryData(queryKeys.candidate(X), card);
    });
    expect(lifetime.capture().isCurrent()).toBe(false);
    expect(lifetime.snapshot().kind).toBe('retired');
    lifetime.dispose();
  },
);
it.each(['dto', 'nonmergeable', 'ordering'])(
  'rejects unusable first %s success',
  (kind) => {
    const { client, lifetime } = setup();
    lifetime.select(X);
    client.setQueryData(
      queryKeys.candidate(X),
      kind === 'dto'
        ? { id: X }
        : {
            ...card,
            ...(kind === 'nonmergeable'
              ? { canMerge: false }
              : { createdAt: undefined }),
          },
    );
    expect(lifetime.snapshot().kind).toBe('retired');
    lifetime.dispose();
  },
);
it('ignores detached Query and old cleanup then disposes subscriptions', () => {
  const { client, lifetime } = setup();
  const cache = client.getQueryCache();
  const original = cache.subscribe.bind(cache);
  let active = 0;
  vi.spyOn(cache, 'subscribe').mockImplementation((listener) => {
    active += 1;
    const stop = original(listener);
    return () => {
      active -= 1;
      stop();
    };
  });
  const token = lifetime.select(X);
  if (token === null) throw new Error('Selection rejected');
  client.setQueryData(queryKeys.candidate(X), card);
  const old = cache.find({ queryKey: queryKeys.candidate(X) });
  client.removeQueries({ queryKey: queryKeys.candidate(X) });
  client.setQueryData(queryKeys.candidate(X), card);
  old?.setState({ status: 'error', error: new ApiError(404, 'NOT_FOUND') });
  expect(lifetime.capture().isCurrent()).toBe(true);
  lifetime.select(Y);
  lifetime.dispose(token);
  client.setQueryData(queryKeys.candidate(Y), { ...card, id: Y });
  expect(lifetime.capture().isCurrent()).toBe(true);
  lifetime.dispose();
  lifetime.dispose();
  expect(active).toBe(0);
  expect(lifetime.capture().isCurrent()).toBe(false);
});

it('never exposes a partially installed authority to synchronous subscribers', () => {
  const { client, lifetime } = setup();
  client.setQueryData(queryKeys.candidate(X), card);
  const states: boolean[] = [];
  const stop = lifetime.subscribe(() => {
    states.push(lifetime.capture().isCurrent());
  });
  lifetime.select(X);
  expect(lifetime.snapshot().kind).toBe('ready');
  expect(states).toEqual([true]);
  stop();
  lifetime.dispose();
});
it('survives StrictMode cleanup before selection and invalidates a mounted selection on unmount', () => {
  const { client, hook } = setup();
  const lifetime = new MergeSelectionLifetime(client, hook.result.current);
  const owner = renderHook(
    () => {
      useLayoutEffect(() => () => lifetime.dispose(), []);
      return lifetime;
    },
    { wrapper: ({ children }) => createElement(StrictMode, null, children) },
  );
  const token = lifetime.select(X);
  if (token === null) throw new Error('Selection rejected');
  client.setQueryData(queryKeys.candidate(X), card);
  const capture = lifetime.capture();
  expect(capture.isCurrent()).toBe(true);
  owner.unmount();
  expect(capture.isCurrent()).toBe(false);
  lifetime.select(Y);
  lifetime.dispose(token);
  client.setQueryData(queryKeys.candidate(Y), { ...card, id: Y });
  expect(lifetime.capture().isCurrent()).toBe(true);
  lifetime.dispose();
});
it.each(['missing', 'invalid', 'error'])(
  'refuses initialization with %s canonical me',
  (kind) => {
    const { client, lifetime } = setup();
    act(() => {
      if (kind === 'missing')
        client.removeQueries({ queryKey: queryKeys.me() });
      if (kind === 'invalid') client.setQueryData(queryKeys.me(), { user: {} });
      if (kind === 'error')
        client
          .getQueryCache()
          .find({ queryKey: queryKeys.me() })
          ?.setState({ status: 'error', error: new Error('offline') });
    });
    client.setQueryData(queryKeys.candidate(X), card);
    lifetime.select(X);
    expect(lifetime.snapshot().kind).toBe('retired');
    expect(lifetime.capture().isCurrent()).toBe(false);
    lifetime.dispose();
  },
);

it('drops UI subscriptions on disposal without allowing old token cleanup to affect replacement', () => {
  const { lifetime } = setup();
  const listener = vi.fn();
  lifetime.subscribe(listener);
  lifetime.select(X);
  listener.mockClear();
  lifetime.dispose();
  lifetime.select(Y);
  expect(listener).not.toHaveBeenCalled();
  lifetime.dispose();
});
