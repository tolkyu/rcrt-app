import {
  formerEmployeeRequest,
  classifyFormerEmployeeFailure,
} from '@/lib/candidate-flag-request';
import {
  mergeCandidateRequest,
  classifyCandidateMergeFailure,
} from '@/lib/candidate-merge-request';
import {
  dehydrate,
  isCancelledError,
  QueryClient,
} from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { HISTORY_FILTERS } from '@/lib/candidate-history';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
} from '@/lib/schemas/candidate-card';

const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const OTHER = '12345678-abcd-4abc-8abc-abcdefabcdef';
const card = candidateCardSchema.parse({
  id: ID,
  publicNo: '9007199254740993',
  version: 1,
  photoFileId: null,
  canEdit: false,
  fullName: 'Ірина Коваль',
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: null,
  expectedSalary: { amountMinor: '9007199254740993123', currency: 'UAH' },
  owner: { id: OTHER, fullName: 'Олена Бондар', isActive: true },
  lastActivityAt: '2026-12-07T10:00:00.000Z',
  canDelete: false,
  canTransfer: false,
  canSetFormerEmployee: false,
  canClearFormerEmployee: false,
  canMerge: false,
  verticalId: '00000000-0000-4000-8000-000000000002',
  canAddToVacancy: false,
  canSubmitToPosition: false,
  applications: [],
});
const page = candidateHistoryPageSchema.parse({
  items: [
    {
      id: '9007199254740993',
      occurredAt: '2026-12-07T10:00:00.000Z',
      actor: null,
      applicationId: null,
      type: 'candidate.created',
    },
  ],
  nextCursor: null,
});
const fetchMock = vi.fn<typeof fetch>();
let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  fetchMock
    .mockReset()
    .mockImplementation(async (url) =>
      Response.json(String(url).includes('/history?') ? page : card),
    );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

describe('card and history transport', () => {
  it('uses encoded card path, real schema, session credentials and background headers', async () => {
    const id = `${ID}/?app=x#fragment`;
    const result = await client.fetchQuery(candidateCardQuery(id));
    expect(result).toEqual(card);
    expect(result).not.toHaveProperty('contacts');
    expect(result).not.toHaveProperty('status');
    expect(result).not.toHaveProperty('formerEmployee');
    expect(result.expectedSalary?.amountMinor).toBe('9007199254740993123');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/v1/candidates/${ID}%2F%3Fapp%3Dx%23fragment`,
    );
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-Activity': 'background' },
    });
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBeUndefined();
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
  it.each(HISTORY_FILTERS)(
    'requests only the selected history filter %s with no initial cursor',
    async (filter) => {
      const result = await client.fetchInfiniteQuery(
        candidateHistoryQuery(ID.toUpperCase(), filter),
      );
      expect(result).toEqual({ pages: [page], pageParams: [null] });
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe(
        `/api/v1/candidates/${ID.toUpperCase()}/history?filter=${filter}`,
      );
      expect(init).toMatchObject({
        method: 'GET',
        credentials: 'same-origin',
        headers: { 'X-Activity': 'background' },
      });
      expect(init?.body).toBeUndefined();
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      const serialized: unknown = JSON.parse(JSON.stringify(dehydrate(client)));
      expect(serialized).toMatchObject({
        queries: [{ state: { data: { pageParams: [null] } } }],
      });
    },
  );
  it('paginates the same filter with an opaque encoded cursor and stops at null', async () => {
    const cursor = 'sealed&filter=files?cursor=other+#/%\r\n';
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...page, nextCursor: cursor }),
    );
    const options = candidateHistoryQuery(ID, 'stages');
    const result = await client.fetchInfiniteQuery({ ...options, pages: 10 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.pageParams).toEqual([null, cursor]);
    expect(result.pages[1]?.nextCursor).toBeNull();
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/v1/candidates/${ID}/history?filter=stages&cursor=sealed%26filter%3Dfiles%3Fcursor%3Dother%2B%23%2F%25%0D%0A`,
    );
    const search = new URL(
      String(fetchMock.mock.calls[1]?.[0]),
      'https://example.org',
    ).searchParams;
    expect(search.getAll('filter')).toEqual(['stages']);
    expect(search.getAll('cursor')).toEqual([cursor]);
    expect(JSON.stringify(options.queryKey)).not.toContain(cursor);
    await client.fetchInfiniteQuery(candidateHistoryQuery(ID, 'fields'));
    expect(fetchMock.mock.lastCall?.[0]).toBe(
      `/api/v1/candidates/${ID}/history?filter=fields`,
    );
    expect(client.getQueryData(options.queryKey)).toEqual(result);
  });
  it('strips extra success payload data through the lazy real schemas', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...card, secret: 'private' }),
    );
    expect(await client.fetchQuery(candidateCardQuery(ID))).toEqual(card);
    fetchMock.mockResolvedValueOnce(
      Response.json({
        ...page,
        secret: 'private',
        items: page.items.map((item) => ({
          ...item,
          data: { secret: 'private' },
        })),
      }),
    );
    expect(
      await client.fetchInfiniteQuery(candidateHistoryQuery(ID, 'all')),
    ).toEqual({ pages: [page], pageParams: [null] });
  });
  it.each(['card', 'history'] as const)(
    'rejects malformed %s DTOs without caching success',
    async (kind) => {
      fetchMock.mockImplementation(async () =>
        Response.json(
          kind === 'card'
            ? { ...card, publicNo: 'bad' }
            : { items: 'bad', nextCursor: null },
        ),
      );
      const pending =
        kind === 'card'
          ? client.fetchQuery({ ...candidateCardQuery(ID), retry: false })
          : client.fetchInfiniteQuery({
              ...candidateHistoryQuery(ID, 'all'),
              retry: false,
            });
      await expect(pending).rejects.toMatchObject({ name: 'ZodError' });
      expect(
        client.getQueryData(
          kind === 'card'
            ? queryKeys.candidate(ID)
            : queryKeys.candidateHistory(ID, 'all'),
        ),
      ).toBeUndefined();
    },
  );
});

describe('owned candidate key isolation', () => {
  it('normalizes IDs, nests history and keeps filters and other candidates separate', async () => {
    expect(queryKeys.candidateAll()).toEqual(['candidate']);
    expect(candidateCardQuery(ID.toUpperCase()).queryKey).toEqual([
      'candidate',
      ID,
    ]);
    expect(candidateHistoryQuery(ID.toUpperCase(), 'fields').queryKey).toEqual([
      'candidate',
      ID,
      'history',
      'fields',
    ]);
    client.setQueryData(queryKeys.candidates({}), 'list');
    client.setQueryData(queryKeys.candidateSearch({}, 'hash'), 'search');
    client.setQueryData(queryKeys.candidateFilterOptions(), 'options');
    await client.fetchQuery(candidateCardQuery(ID));
    await client.fetchQuery(candidateCardQuery(OTHER));
    for (const filter of HISTORY_FILTERS)
      await client.fetchInfiniteQuery(candidateHistoryQuery(ID, filter));
    await client.fetchInfiniteQuery(candidateHistoryQuery(OTHER, 'all'));
    await client.cancelQueries({ queryKey: queryKeys.candidatesAll() });
    client.removeQueries({ queryKey: queryKeys.candidatesAll() });
    expect(client.getQueryData(queryKeys.candidate(ID))).toEqual(card);
    for (const filter of HISTORY_FILTERS)
      expect(
        client.getQueryData(queryKeys.candidateHistory(ID, filter)),
      ).toEqual({ pages: [page], pageParams: [null] });
    client.removeQueries({ queryKey: queryKeys.candidate(ID.toUpperCase()) });
    expect(
      client.getQueryCache().findAll({ queryKey: queryKeys.candidate(ID) }),
    ).toHaveLength(0);
    expect(client.getQueryData(queryKeys.candidate(OTHER))).toEqual(card);
    expect(
      client.getQueryData(queryKeys.candidateHistory(OTHER, 'all')),
    ).toBeDefined();
    client.removeQueries({ queryKey: queryKeys.candidateAll() });
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
  it.each(['card', 'history'] as const)(
    'list cleanup cannot abort %s but owned cancellation reaches fetch',
    async (kind) => {
      fetchMock.mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            const signal = init?.signal;
            if (!signal) {
              reject(new Error('Missing fetch signal'));
              return;
            }
            signal.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            );
          }),
      );
      const key =
        kind === 'card'
          ? queryKeys.candidate(ID)
          : queryKeys.candidateHistory(ID, 'all');
      const pending = (
        kind === 'card'
          ? client.fetchQuery(candidateCardQuery(ID))
          : client.fetchInfiniteQuery(candidateHistoryQuery(ID, 'all'))
      ).catch((error: unknown) => error);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      const signal = fetchMock.mock.lastCall?.[1]?.signal;
      await client.cancelQueries({ queryKey: queryKeys.candidatesAll() });
      client.removeQueries({ queryKey: queryKeys.candidatesAll() });
      expect(signal?.aborted).toBe(false);
      expect(client.getQueryState(key)?.fetchStatus).toBe('fetching');
      await client.cancelQueries({ queryKey: queryKeys.candidate(ID) });
      expect(signal?.aborted).toBe(true);
      expect(isCancelledError(await pending)).toBe(true);
      expect(client.getQueryData(key)).toBeUndefined();
    },
  );
});

describe('existing bounded retry policy through actual requests', () => {
  it('reuses the existing policy in both factories', () => {
    expect(candidateCardQuery(ID).retry).toBe(retryServerErrors);
    expect(candidateHistoryQuery(ID, 'all').retry).toBe(retryServerErrors);
  });
  it.each([
    [400, 'INVALID_INPUT', 1],
    [401, 'MFA_REQUIRED', 1],
    [403, 'FORBIDDEN', 1],
    [404, 'NOT_FOUND', 1],
    [429, 'RATE_LIMITED', 1],
    [401, 'SESSION_EXPIRED', 2],
    [500, 'INTERNAL', 3],
  ] as const)(
    'bounds card error %s %s to %s attempts',
    async (status, code, calls) => {
      fetchMock.mockImplementation(async () =>
        Response.json({ code }, { status }),
      );
      await expect(client.fetchQuery(candidateCardQuery(ID))).rejects.toEqual(
        new ApiError(status, code),
      );
      expect(fetchMock).toHaveBeenCalledTimes(calls);
    },
  );
  it('retries a transient session error once and adopts the next cookie-backed success', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 }),
    );
    expect(await client.fetchQuery(candidateCardQuery(ID))).toEqual(card);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.every(
        ([, init]) => init?.credentials === 'same-origin',
      ),
    ).toBe(true);
  });
  it('retries history server errors twice but does not retry an invalid cursor response', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ code: 'INTERNAL' }, { status: 503 }),
    );
    await expect(
      client.fetchInfiniteQuery(candidateHistoryQuery(ID, 'files')),
    ).rejects.toEqual(new ApiError(503, 'INTERNAL'));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(
        Response.json({ code: 'INVALID_CURSOR' }, { status: 400 }),
      );
    await expect(
      client.fetchInfiniteQuery(candidateHistoryQuery(ID, 'fields')),
    ).rejects.toEqual(new ApiError(400, 'INVALID_CURSOR'));
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it.each(['card', 'history'] as const)(
    'bounds %s network retries to three attempts',
    async (kind) => {
      const error = new TypeError('Failed to fetch');
      fetchMock.mockRejectedValue(error);
      await expect(
        kind === 'card'
          ? client.fetchQuery(candidateCardQuery(ID))
          : client.fetchInfiniteQuery(candidateHistoryQuery(ID, 'all')),
      ).rejects.toBe(error);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    },
  );
});

describe('actual mutation schema dispatch boundary', () => {
  it.each(['flag', 'merge'])(
    'retires %s during actual schema resolution before fetch',
    async (kind) => {
      let current = true;
      const request =
        kind === 'flag'
          ? formerEmployeeRequest(
              ID,
              {
                method: 'PUT',
                body: { expectedVersion: 1, leftOn: '2026-10-01' },
              },
              () => current,
            )
          : mergeCandidateRequest(
              ID,
              {
                intoCandidateId: OTHER,
                expectedVersion: 1,
                intoExpectedVersion: 1,
                reason: 'Duplicate',
              },
              'key',
              () => current,
            );
      current = false;
      await expect(request).rejects.toMatchObject({ name: 'AbortError' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(() =>
        classifyFormerEmployeeFailure(
          new DOMException('Retired', 'AbortError'),
        ),
      ).toThrow(DOMException);
      expect(() =>
        classifyCandidateMergeFailure(
          new DOMException('Retired', 'AbortError'),
        ),
      ).toThrow(DOMException);
    },
  );
  it('dispatches one live guarded request through the real schema', async () => {
    await formerEmployeeRequest(
      ID,
      { method: 'PUT', body: { expectedVersion: 1, leftOn: '2026-10-01' } },
      () => true,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
