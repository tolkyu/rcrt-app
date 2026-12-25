import { CandidateActionHistory } from '@/components/candidates/candidate-action-opening';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, StrictMode, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  useCandidateActionLifetime,
  type CandidateActionOpening,
} from '@/components/candidates/use-candidate-action-lifetime';
import { ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';

const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const card = candidateCardSchema.parse({
  id: ID,
  publicNo: '1',
  version: 1,
  fullName: 'Fixture',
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
  canSetFormerEmployee: true,
  canClearFormerEmployee: true,
  canMerge: true,
  formerEmployee: false,
  applications: [],
});
const opening: CandidateActionOpening = {
  candidateId: ID,
  version: 1,
  token: 'one',
  mode: 'set',
  allowed: true,
  formerEmployee: false,
};
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});
function setup(initial = opening) {
  const client = new QueryClient();
  clients.push(client);
  client.setQueryData(queryKeys.candidate(ID), card);
  const hook = renderHook(({ facts }) => useCandidateActionLifetime(facts), {
    initialProps: { facts: initial },
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
  return { client, hook };
}
it.each(['version', 'capability', 'flag'])(
  'keeps %s retirement sticky through synchronous restoration',
  (change) => {
    const { client, hook } = setup();
    const capture = hook.result.current.capture();
    act(() => {
      client.setQueryData(queryKeys.candidate(ID), {
        ...card,
        ...(change === 'version'
          ? { version: 2 }
          : change === 'capability'
            ? { canSetFormerEmployee: false }
            : { formerEmployee: true }),
      });
      client.setQueryData(queryKeys.candidate(ID), card);
    });
    expect(hook.result.current.failure).toBe('stale');
    expect(capture.isCurrent()).toBe(false);
  },
);
it('keeps benign object refresh and absent pending revalidation current', () => {
  const { client, hook } = setup();
  act(() => {
    client.setQueryData(queryKeys.candidate(ID), { ...card });
    client
      .getQueryCache()
      .find({ queryKey: queryKeys.candidate(ID) })
      ?.setState({ data: undefined, status: 'pending' });
    client.setQueryData(queryKeys.candidate(ID), card);
  });
  expect(hook.result.current.failure).toBeNull();
  expect(hook.result.current.capture().isCurrent()).toBe(true);
});
it.each([
  [403, 'FORBIDDEN', 'forbidden'],
  [404, 'NOT_FOUND', 'gone'],
  [401, 'MFA_REQUIRED', 'mfaRequired'],
  [401, 'SESSION_EXPIRED', 'forbidden'],
] as const)('keeps denial %s/%s sticky', (status, code, failure) => {
  const { client, hook } = setup();
  act(() => {
    client
      .getQueryCache()
      .find({ queryKey: queryKeys.candidate(ID) })
      ?.setState({ status: 'error', error: new ApiError(status, code) });
    client.setQueryData(queryKeys.candidate(ID), card);
  });
  expect(hook.result.current.failure).toBe(failure);
});
it('allocates a fresh lifetime only for a fresh opening token and invalidates old capture', () => {
  const { hook } = setup();
  const old = hook.result.current.capture();
  act(() => hook.result.current.retire('stale'));
  hook.rerender({ facts: { ...opening } });
  expect(hook.result.current.failure).toBe('stale');
  hook.rerender({ facts: { ...opening, token: 'two' } });
  expect(hook.result.current.failure).toBeNull();
  expect(old.isCurrent()).toBe(false);
});
it('validates successful DTO data before comparing scalar fields', () => {
  const { client, hook } = setup();
  act(() => client.setQueryData(queryKeys.candidate(ID), { version: 1 }));
  expect(hook.result.current.failure).toBe('stale');
});
it('ignores a detached old query and disposes its subscriber at unmount', () => {
  const { client, hook } = setup();
  const old = client
    .getQueryCache()
    .find({ queryKey: queryKeys.candidate(ID) });
  act(() => {
    client.removeQueries({ queryKey: queryKeys.candidate(ID) });
    client.setQueryData(queryKeys.candidate(ID), card);
    old?.setState({ status: 'success', data: { ...card, version: 2 } });
  });
  expect(hook.result.current.failure).toBeNull();
  const capture = hook.result.current.capture();
  hook.unmount();
  expect(capture.isCurrent()).toBe(false);
  const scan = vi.spyOn(candidateCardSchema, 'safeParse');
  client.setQueryData(queryKeys.candidate(ID), { ...card, version: 2 });
  expect(scan).not.toHaveBeenCalled();
  scan.mockRestore();
});
it('detects a newer canonical version on late first mount against frozen opening facts', () => {
  const { hook } = setup({ ...opening, version: 0 });
  expect(hook.result.current.failure).toBe('stale');
});

it('consumes retained pre-mount transient history without a new baseline', () => {
  const client = new QueryClient();
  clients.push(client);
  client.setQueryData(queryKeys.candidate(ID), card);
  const history = new CandidateActionHistory(client, opening);
  client.setQueryData(queryKeys.candidate(ID), { ...card, version: 2 });
  client.setQueryData(queryKeys.candidate(ID), card);
  const hook = renderHook(() => useCandidateActionLifetime(opening, history), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
  expect(hook.result.current.failure).toBe('stale');
  hook.unmount();
  history.dispose();
});
it('subscribes synchronously and releases the early observer exactly once', () => {
  const client = new QueryClient();
  clients.push(client);
  client.setQueryData(queryKeys.candidate(ID), card);
  const cache = client.getQueryCache();
  const original = cache.subscribe.bind(cache);
  const stopped = vi.fn();
  const subscribe = vi
    .spyOn(cache, 'subscribe')
    .mockImplementation((listener) => {
      const stop = original(listener);
      return () => {
        stop();
        stopped();
      };
    });
  const history = new CandidateActionHistory(client, opening);
  expect(subscribe).toHaveBeenCalledTimes(1);
  history.dispose();
  history.dispose();
  expect(stopped).toHaveBeenCalledTimes(1);
  client.setQueryData(queryKeys.candidate(ID), { ...card, version: 2 });
  expect(history.snapshot()).toBeNull();
  expect(history.capture().isCurrent()).toBe(false);
});
it('fails closed on malformed successful scalars before a lazy schema loads', () => {
  const client = new QueryClient();
  clients.push(client);
  client.setQueryData(queryKeys.candidate(ID), card);
  const history = new CandidateActionHistory(client, opening);
  client.setQueryData(queryKeys.candidate(ID), {
    ...card,
    canSetFormerEmployee: 'true',
  });
  client.setQueryData(queryKeys.candidate(ID), card);
  expect(history.snapshot()).toBe('stale');
  history.dispose();
});

it('cleans StrictMode observer retries without orphaning the retained history', () => {
  const client = new QueryClient();
  clients.push(client);
  client.setQueryData(queryKeys.candidate(ID), card);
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
  const history = new CandidateActionHistory(client, opening);
  const hook = renderHook(() => useCandidateActionLifetime(opening, history), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(
        StrictMode,
        null,
        createElement(QueryClientProvider, { client }, children),
      ),
  });
  expect(history.capture().isCurrent()).toBe(true);
  hook.unmount();
  expect(active).toBe(1);
  history.dispose();
  expect(active).toBe(0);
});

it('keeps frozen current merge ordering sticky across restoration', () => {
  const client = new QueryClient();
  clients.push(client);
  const initial = { ...card, createdAt: '2026-10-01T08:00:00.000Z' };
  client.setQueryData(queryKeys.candidate(ID), initial);
  const history = new CandidateActionHistory(client, {
    ...opening,
    mode: 'merge',
    createdAt: initial.createdAt,
  });
  client.setQueryData(queryKeys.candidate(ID), {
    ...initial,
    createdAt: '2026-09-01T08:00:00.000Z',
  });
  client.setQueryData(queryKeys.candidate(ID), initial);
  expect(history.snapshot()).toBe('stale');
  history.dispose();
});
it('accepts equal merge instants across timestamp representations and rejects missing order', () => {
  const client = new QueryClient();
  clients.push(client);
  const initial = { ...card, createdAt: '2026-10-01T08:00:00.000Z' };
  client.setQueryData(queryKeys.candidate(ID), initial);
  const history = new CandidateActionHistory(client, {
    ...opening,
    mode: 'merge',
    createdAt: initial.createdAt,
  });
  client.setQueryData(queryKeys.candidate(ID), {
    ...initial,
    createdAt: '2026-10-01T10:00:00+02:00',
  });
  expect(history.snapshot()).toBeNull();
  client.setQueryData(queryKeys.candidate(ID), card);
  expect(history.snapshot()).toBe('stale');
  history.dispose();
});
