import { QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import {
  vacancyApplicationsQuery,
  vacancyStageCountsQuery,
} from '@/lib/queries/vacancy-applications';
import { queryKeys } from '@/lib/query-keys';
import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const clients: QueryClient[] = [];
const client = () => {
  const value = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } },
  });
  clients.push(value);
  return value;
};
const counts = {
  stages: ACTIVE_APPLICATION_STAGES.map((stage) => ({ stage, count: 2 })),
  closed: 1,
};
afterEach(() => {
  for (const value of clients) value.clear();
  clients.length = 0;
  vi.unstubAllGlobals();
});

it('uses typed null first page, sealed continuation, current parent/tab and background transport; null ends paging', async () => {
  const cursor = 'a'.repeat(70);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ items: [], nextCursor: cursor }))
    .mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }));
  vi.stubGlobal('fetch', fetch);
  const options = vacancyApplicationsQuery(id, 'closed');
  const result = await client().fetchInfiniteQuery({ ...options, pages: 3 });
  expect(result.pageParams).toEqual([null, cursor]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls.map((call) => String(call[0]))).toEqual([
    `/api/v1/vacancies/${id}/applications?state=closed`,
    `/api/v1/vacancies/${id}/applications?state=closed&cursor=${cursor}`,
  ]);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    credentials: 'same-origin',
    headers: { 'X-Activity': 'background' },
    signal: expect.any(AbortSignal),
  });
  expect(options).not.toHaveProperty('placeholderData');
});
it('isolates parent and tab keys, normalizes UUID case and never copies previous data', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ items: [], nextCursor: null }),
    ),
  );
  const c = client();
  await c.fetchInfiniteQuery(vacancyApplicationsQuery(id, 'active'));
  expect(
    c.getQueryData(queryKeys.vacancyApplications(other, 'active')),
  ).toBeUndefined();
  expect(
    c.getQueryData(queryKeys.vacancyApplications(id, 'closed')),
  ).toBeUndefined();
  expect(queryKeys.vacancyApplications(id.toUpperCase(), 'active')).toEqual(
    queryKeys.vacancyApplications(id, 'active'),
  );
  expect(queryKeys.vacancyStageCounts(id)).not.toEqual(
    queryKeys.vacancyStageCounts(other),
  );
});
it('fetches canonical counts through the real response validator', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json(counts),
  );
  vi.stubGlobal('fetch', fetch);
  expect(await client().fetchQuery(vacancyStageCountsQuery(id))).toEqual(
    counts,
  );
  expect(fetch.mock.calls[0]?.[0]).toBe(`/api/v1/vacancies/${id}/stage-counts`);
});
it.each([403, 404, 400])(
  'refuses status %s without retry or cached fallback',
  async (status) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ code: 'REFUSED' }, { status }),
    );
    vi.stubGlobal('fetch', fetch);
    const c = client();
    await expect(
      c.fetchInfiniteQuery(vacancyApplicationsQuery(id, 'active')),
    ).rejects.toMatchObject({ status });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(
      c.getQueryData(queryKeys.vacancyApplications(id, 'active')),
    ).toBeUndefined();
  },
);
it('preserves bounded server/session retry and does not retry MFA', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ code: 'INTERNAL' }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }));
  vi.stubGlobal('fetch', fetch);
  await client().fetchInfiniteQuery(vacancyApplicationsQuery(id, 'active'));
  expect(fetch).toHaveBeenCalledTimes(2);
  const retry = vacancyStageCountsQuery(id).retry;
  expect(typeof retry).toBe('function');
  if (typeof retry !== 'function') throw Error('Missing retry policy');
  expect(retry(0, new ApiError(401, 'SESSION_EXPIRED'))).toBe(true);
  expect(retry(1, new ApiError(401, 'SESSION_EXPIRED'))).toBe(false);
  expect(retry(0, new ApiError(401, 'MFA_REQUIRED'))).toBe(false);
});
it('rejects unexpected contact response keys and invalid counts without poisoning data', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ items: [], nextCursor: null, email: 'private' }),
    ),
  );
  const c = client();
  await expect(
    c.fetchInfiniteQuery(vacancyApplicationsQuery(id, 'active')),
  ).rejects.toBeInstanceOf(Error);
  expect(
    c.getQueryData(queryKeys.vacancyApplications(id, 'active')),
  ).toBeUndefined();
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ stages: [], closed: 0 }),
    ),
  );
  await expect(
    c.fetchQuery(vacancyStageCountsQuery(id)),
  ).rejects.toBeInstanceOf(Error);
  expect(c.getQueryData(queryKeys.vacancyStageCounts(id))).toBeUndefined();
});
it('forwards actual QueryClient cancellation to fetch', async () => {
  let observed: AbortSignal | null | undefined;
  const fetch = vi.fn(
    (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        observed = init?.signal;
        observed?.addEventListener('abort', () =>
          reject(new DOMException('cancelled', 'AbortError')),
        );
      }),
  );
  vi.stubGlobal('fetch', fetch);
  const c = client(),
    options = vacancyApplicationsQuery(id, 'active');
  const pending = c.fetchInfiniteQuery(options);
  const rejection = expect(pending).rejects.toBeInstanceOf(Error);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  await c.cancelQueries({ queryKey: options.queryKey });
  await rejection;
  expect((() => observed)()?.aborted).toBe(true);
  expect(c.getQueryData(options.queryKey)).toBeUndefined();
});
