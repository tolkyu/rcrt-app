import {
  QueryClientProvider,
  useQuery,
  type QueryClient,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandidateHistoryFeed } from '@/components/candidates/candidate-history-feed';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { ApiError } from '@/lib/api-client';
import type { HistoryFilter } from '@/lib/candidate-history';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import { makeQueryClient } from '@/lib/query-client';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
} from '@/lib/schemas/candidate-card';
import { effectiveGrantSchema, type Me } from '@/lib/schemas/me';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const OTHER = '12345678-abcd-4abc-8abc-abcdefabcdef';
const card = candidateCardSchema.parse({
  id: ID,
  publicNo: '1',
  fullName: 'Private candidate',
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: null,
  expectedSalary: null,
  owner: { id: OTHER, fullName: 'Owner', isActive: true },
  lastActivityAt: '2026-12-07T10:00:00.000Z',
  applications: [],
});
const grants: Me['grants'] = ['candidate.read'].map((permission) =>
  effectiveGrantSchema.parse({
    permission,
    scope: 'VERTICAL',
    stage: null,
    verticalIds: [ID, OTHER],
  }),
);

type RawEvent = { id: string; at: string; type?: string };
const raw = ({ id, at, type = 'candidate.created' }: RawEvent) => ({
  id,
  type,
  occurredAt: at,
  actor: null,
  applicationId: null,
});
const pageOf = (events: RawEvent[], nextCursor: string | null) =>
  candidateHistoryPageSchema.parse({ items: events.map(raw), nextCursor });

const FIRST = pageOf(
  [
    { id: '5', at: '2026-12-07T12:00:00.000Z' },
    { id: '4', at: '2026-12-07T09:00:00.000Z' },
    { id: '3', at: '2026-12-02T09:00:00.000Z' },
  ],
  'c1',
);
const SECOND = pageOf(
  [
    { id: '3', at: '2026-12-02T09:00:00.000Z' },
    { id: '2', at: '2026-11-30T22:30:00.000Z' },
    { id: '1', at: '2026-11-30T10:00:00.000Z' },
  ],
  null,
);
const STAGES = pageOf(
  [
    {
      id: '10',
      at: '2026-12-05T09:00:00.000Z',
      type: 'candidate.merged',
    },
  ],
  's1',
);

type Reply = (filter: string, cursor: string | null) => Response | 'hold';
const requests: { filter: string; cursor: string | null }[] = [];
const held: ((response: Response) => void)[] = [];
let reply: Reply;
let cardReply: () => Response;
const fetchMock = vi.fn<typeof fetch>();
const clients: QueryClient[] = [];
let latest: QueryClient | undefined;

function Host({ initial = 'all' }: { initial?: HistoryFilter }) {
  const [filter, setFilter] = useState<HistoryFilter>(initial);
  const cardOptions = candidateCardQuery(ID);
  const historyOptions = candidateHistoryQuery(ID, filter);
  const access = useCandidateCardAccess({
    candidateId: ID,
    grants,
    readKeys: [cardOptions.queryKey, historyOptions.queryKey],
    clearLocal: () => setFilter('all'),
    refresh: () => undefined,
  });
  useQuery({
    ...cardOptions,
    enabled: access.enabled,
    subscribed: access.state.kind !== 'unavailable',
    retryDelay: 0,
  });
  return createElement(CandidateHistoryFeed, {
    candidateId: ID,
    filter,
    onFilterChange: setFilter,
    access,
  });
}

function mount(initial?: HistoryFilter) {
  const client = makeQueryClient(null);
  client.setDefaultOptions({
    queries: { retryDelay: 0, gcTime: Infinity, staleTime: 0 },
  });
  clients.push(client);
  latest = client;
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: { candidates: copy, common: messages.common },
        children: createElement(Host, { initial }),
      }),
    }),
  );
}

const ids = () =>
  [...document.querySelectorAll('[data-event-id]')].map((node) =>
    node.getAttribute('data-event-id'),
  );
const rowsReady = (count: number) =>
  waitFor(() => expect(ids()).toHaveLength(count));
const json = (body: unknown, status = 200) => Response.json(body, { status });

beforeEach(() => {
  requests.length = 0;
  held.length = 0;
  cardReply = () => json(card);
  reply = (filter, cursor) =>
    filter === 'stages' ? json(STAGES) : json(cursor === 'c1' ? SECOND : FIRST);
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), 'https://example.org');
    if (!url.pathname.endsWith('/history')) return cardReply();
    const filter = url.searchParams.get('filter') ?? '';
    const cursor = url.searchParams.get('cursor');
    requests.push({ filter, cursor });
    const result = reply(filter, cursor);
    if (result === 'hold')
      return new Promise<Response>((resolve) => held.push(resolve));
    return result;
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
  cleanup();
  await act(async () => {
    for (const resolve of held.splice(0)) resolve(json(FIRST));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

describe('candidate history feed [CAND-04-2]', () => {
  it('groups rows under month and day headings in Europe/Kyiv, each day with its own list', async () => {
    reply = () =>
      json(
        pageOf(
          [
            { id: '9', at: '2026-12-31T22:30:00.000Z' },
            { id: '8', at: '2026-12-31T10:00:00.000Z' },
          ],
          null,
        ),
      );
    mount();
    await rowsReady(2);
    const headings = screen
      .getAllByRole('heading')
      .map((node) => [node.tagName, node.textContent]);
    expect(headings).toEqual([
      ['H3', 'січень 2027 р.'],
      ['H4', '1 січня'],
      ['H3', 'грудень 2026 р.'],
      ['H4', '31 грудня'],
    ]);
    for (const row of document.querySelectorAll('[data-event-id]'))
      expect(row.parentElement?.tagName).toBe('UL');
    expect(document.querySelectorAll('ul')).toHaveLength(2);
  });

  it('loads the next page with the server cursor, dedupes by id and keeps server order', async () => {
    mount();
    await rowsReady(3);
    expect(ids()).toEqual(['5', '4', '3']);
    expect(screen.getByRole('status', { name: '' }).textContent).toBe(
      'Показано 3 події',
    );
    fireEvent.click(
      screen.getByRole('button', { name: copy.history.loadMore }),
    );
    await rowsReady(5);
    expect(ids()).toEqual(['5', '4', '3', '2', '1']);
    expect(requests).toEqual([
      { filter: 'all', cursor: null },
      { filter: 'all', cursor: 'c1' },
    ]);
    expect(
      screen.queryByRole('button', { name: copy.history.loadMore }),
    ).toBeNull();
    expect(screen.getByText('Показано 5 подій')).toBeTruthy();
  });

  it('a filter change is a server filter that never carries the previous cursor', async () => {
    mount();
    await rowsReady(3);
    fireEvent.click(
      screen.getByRole('button', { name: copy.history.loadMore }),
    );
    await rowsReady(5);
    fireEvent.click(
      screen.getByRole('radio', { name: copy.history.filters.stages }),
    );
    await waitFor(() => expect(ids()).toEqual(['10']));
    expect(requests.at(-1)).toEqual({ filter: 'stages', cursor: null });
    expect(requests.filter((item) => item.filter === 'stages')).toEqual([
      { filter: 'stages', cursor: null },
    ]);
    expect(
      screen
        .getByRole('radio', { name: copy.history.filters.stages })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('renders exactly what the server returned for a filter, with no client post-filter', async () => {
    reply = (filter) =>
      json(
        filter === 'files'
          ? pageOf(
              [
                { id: '21', at: '2026-12-05T09:00:00.000Z' },
                {
                  id: '22',
                  at: '2026-12-05T08:00:00.000Z',
                  type: 'application.created',
                },
              ],
              null,
            )
          : FIRST,
      );
    mount('files');
    await rowsReady(2);
    expect(ids()).toEqual(['21', '22']);
  });

  it('shows a skeleton while loading and no rows', async () => {
    reply = () => 'hold';
    mount();
    await screen.findByText(copy.history.loading);
    expect(ids()).toHaveLength(0);
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBe(24);
  });

  it('distinguishes an empty history from an empty filter', async () => {
    reply = () => json(pageOf([], null));
    mount();
    await screen.findByText(copy.history.empty);
    fireEvent.click(
      screen.getByRole('radio', { name: copy.history.filters.files }),
    );
    await screen.findByText(copy.history.filteredEmpty);
    expect(
      screen.queryByRole('button', { name: copy.history.loadMore }),
    ).toBeNull();
  });

  it('retries a failed first page without reopening the gate', async () => {
    reply = () => json({ code: 'INTERNAL' }, 500);
    mount();
    const retry = await screen.findByRole('button', {
      name: copy.history.retry,
    });
    expect(screen.getByRole('alert').textContent).toContain(copy.history.error);
    reply = () => json(FIRST);
    fireEvent.click(retry);
    await rowsReady(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps loaded rows and retries only the failed next page', async () => {
    mount();
    await rowsReady(3);
    reply = (_filter, cursor) =>
      cursor ? json({ code: 'INTERNAL' }, 500) : json(FIRST);
    fireEvent.click(
      screen.getByRole('button', { name: copy.history.loadMore }),
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(copy.history.pageError);
    expect(ids()).toEqual(['5', '4', '3']);
    reply = () => json(SECOND);
    fireEvent.click(
      within(alert).getByRole('button', { name: copy.history.retry }),
    );
    await rowsReady(5);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers a first-page reset after an invalid cursor', async () => {
    mount();
    await rowsReady(3);
    reply = (_filter, cursor) =>
      cursor ? json({ code: 'INVALID_CURSOR' }, 400) : json(FIRST);
    fireEvent.click(
      screen.getByRole('button', { name: copy.history.loadMore }),
    );
    const reset = await screen.findByRole('button', {
      name: copy.history.reset,
    });
    expect(
      screen.queryByRole('button', { name: copy.history.retry }),
    ).toBeNull();
    const before = requests.length;
    fireEvent.click(reset);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(requests.slice(before).every((item) => item.cursor === null)).toBe(
      true,
    );
    expect(ids()).toEqual(['5', '4', '3']);
  });

  it('paints nothing once the gate closes and never paints a held late result', async () => {
    reply = () => 'hold';
    mount();
    await screen.findByText(copy.history.loading);
    const client = latest;
    cardReply = () => json({ code: 'NOT_FOUND' }, 404);
    await act(async () => {
      await client
        ?.fetchQuery({ ...candidateCardQuery(ID), retry: false })
        .catch((error: unknown) => expect(error).toBeInstanceOf(ApiError));
    });
    await waitFor(() =>
      expect(screen.queryByText(copy.history.loading)).toBeNull(),
    );
    expect(document.body.textContent).toBe('');
    await act(async () => {
      for (const resolve of held.splice(0)) resolve(json(FIRST));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(ids()).toHaveLength(0);
    expect(document.body.textContent).toBe('');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('removes rows already painted when a later read is denied', async () => {
    mount();
    await rowsReady(3);
    const client = latest;
    cardReply = () => json({ code: 'FORBIDDEN' }, 403);
    await act(async () => {
      await client
        ?.fetchQuery({ ...candidateCardQuery(ID), retry: false })
        .catch((error: unknown) => expect(error).toBeInstanceOf(ApiError));
    });
    await waitFor(() => expect(ids()).toHaveLength(0));
    expect(document.body.textContent).toBe('');
  });
});
