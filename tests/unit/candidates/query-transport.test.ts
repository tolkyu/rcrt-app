import { isCancelledError, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import type { CandidateListFilters } from '@/lib/candidate-filters';
import {
  candidatesQuery,
  candidateFilterOptionsQuery,
} from '@/lib/queries/candidates';
import { queryKeys } from '@/lib/query-keys';
import { candidateSearchBodySchema } from '@/lib/schemas/candidate';

const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const Q = 'synthetic@example.com';
const EMPTY = { items: [], nextCursor: null };
const fetchMock = vi.fn<typeof fetch>();
let client: QueryClient;
const load = (q?: string) =>
  client.fetchInfiniteQuery({ ...candidatesQuery({}, q), retry: false });

beforeEach(() => {
  client = new QueryClient();
  fetchMock.mockReset().mockResolvedValue(Response.json(EMPTY));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

describe('candidate HTTP transport [ADR-021 B-6, C1]', () => {
  it('POSTs only the owning-schema body, never search in URL or cache keys', async () => {
    const options = candidatesQuery({ stage: ['NEW'], ownerId: ID }, Q);
    await client.fetchInfiniteQuery({ ...options, retry: false });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/v1/candidates/search');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Protection': '1',
        'X-Activity': 'background',
      },
    });
    const body = candidateSearchBodySchema.parse(
      JSON.parse(String(init?.body)),
    );
    expect(body).toEqual({ q: Q, filters: { stage: ['NEW'], ownerId: ID } });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((query) => query.queryKey),
      ),
    ).not.toContain(Q);
    expect(queryKeys.candidatesAll()).toEqual(['candidates']);
  });

  it('carries the server cursor in page-two POST body, not its URL/key', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...EMPTY, nextCursor: 'sealed_cursor-1' }),
    );
    const options = candidatesQuery({}, Q);
    await client.fetchInfiniteQuery({ ...options, pages: 2, retry: false });
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe('/api/v1/candidates/search');
    expect(
      candidateSearchBodySchema.parse(JSON.parse(String(init?.body))),
    ).toEqual({ q: Q, filters: {}, cursor: 'sealed_cursor-1' });
    expect(JSON.stringify(options.queryKey)).not.toContain('sealed_cursor-1');
  });

  it('uses GET without a body for the unsearched list and filter options', async () => {
    await load();
    expect(fetchMock.mock.calls[0]).toEqual([
      '/api/v1/candidates?',
      expect.objectContaining({ method: 'GET' }),
    ]);
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBeUndefined();
    const options = { verticals: [], owners: [], vacancies: [] };
    fetchMock.mockResolvedValueOnce(Response.json(options));
    expect(
      await client.fetchQuery({
        ...candidateFilterOptionsQuery(),
        retry: false,
      }),
    ).toEqual(options);
    expect(fetchMock.mock.lastCall?.[0]).toBe(
      '/api/v1/candidates/filter-options',
    );
  });

  it('keeps list filters on both GET pages and the cursor out of its cache key', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...EMPTY, nextCursor: 'sealed_cursor-1' }),
    );
    const filters: CandidateListFilters = {
      stage: ['NEW', 'REJECTED'],
      source: ['LINKEDIN'],
      verticalId: ID,
      vacancyId: ID,
      ownerId: ID,
      poolOnly: true,
    };
    const options = candidatesQuery(filters);
    await client.fetchInfiniteQuery({ ...options, pages: 2, retry: false });
    for (const [index, [url, init]] of fetchMock.mock.calls.entries()) {
      const params = new URL(String(url), 'https://example.test').searchParams;
      expect(params.getAll('stage')).toEqual(filters.stage);
      expect(params.getAll('source')).toEqual(filters.source);
      for (const key of ['verticalId', 'vacancyId', 'ownerId'])
        expect(params.get(key)).toBe(ID);
      expect(params.get('poolOnly')).toBe('true');
      expect(params.get('cursor')).toBe(index ? 'sealed_cursor-1' : null);
      expect(init?.body).toBeUndefined();
    }
    expect(JSON.stringify(options.queryKey)).not.toContain('sealed_cursor-1');
  });

  it('rejects malformed filter options without caching them', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ verticals: [], owners: 'bad', vacancies: [] }),
    );
    const options = candidateFilterOptionsQuery();
    await expect(
      client.fetchQuery({ ...options, retry: false }),
    ).rejects.toMatchObject({ name: 'ZodError' });
    expect(client.getQueryData(options.queryKey)).toBeUndefined();
  });

  it('preserves role-omitted fields using the real response schema', async () => {
    const row = {
      id: ID,
      publicNo: '1',
      fullName: 'Тестовий Кандидат',
      currentTitle: null,
      currentCompany: null,
      owner: { id: ID, fullName: 'Власник', isActive: true },
      sourceChannel: null,
      tags: [],
      applications: [],
      lastActivityAt: '2026-12-04T00:00:00.000Z',
    };
    fetchMock.mockResolvedValueOnce(Response.json({ ...EMPTY, items: [row] }));
    const result = await load(Q);
    expect(result).toEqual({
      pages: [{ ...EMPTY, items: [row] }],
      pageParams: [null],
    });
    expect(result.pages[0]?.items[0]).not.toHaveProperty('status');
    expect(result.pages[0]?.items[0]).not.toHaveProperty('contacts');
  });

  it('rejects malformed success payloads before caching them', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ items: 'bad', nextCursor: null }),
    );
    await expect(load(Q)).rejects.toMatchObject({ name: 'ZodError' });
    expect(
      client.getQueryData(candidatesQuery({}, Q).queryKey),
    ).toBeUndefined();
  });

  it.each([
    [400, 'SEARCH_QUERY_TOO_SHORT'],
    [401, 'MFA_REQUIRED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'STALE_STATE'],
    [429, 'RATE_LIMITED'],
    [500, 'INTERNAL'],
  ] as const)('preserves problem %i %s', async (status, code) => {
    fetchMock.mockResolvedValueOnce(Response.json({ code }, { status }));
    await expect(load(Q)).rejects.toEqual(new ApiError(status, code));
  });

  it('maps a non-problem HTTP error to INTERNAL', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('upstream failed', { status: 502 }),
    );
    await expect(load(Q)).rejects.toEqual(new ApiError(502, 'INTERNAL'));
  });

  it('propagates network failures without caching a page', async () => {
    const failure = new TypeError('Failed to fetch');
    fetchMock.mockRejectedValueOnce(failure);
    await expect(load(Q)).rejects.toBe(failure);
    expect(
      client.getQueryData(candidatesQuery({}, Q).queryKey),
    ).toBeUndefined();
  });

  it('aborts the actual fetch when the query is cancelled, without caching data', async () => {
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        }),
    );
    const pending = load(Q).catch((error: unknown) => error);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await client.cancelQueries({ queryKey: candidatesQuery({}, Q).queryKey });
    expect(fetchMock.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    expect(isCancelledError(await pending)).toBe(true);
    expect(
      client.getQueryData(candidatesQuery({}, Q).queryKey),
    ).toBeUndefined();
  });
});
