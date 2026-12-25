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
  version: 1,
  photoFileId: null,
  canEdit: false,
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
const cardHeld: ((response: Response) => void)[] = [];
let cardReply: () => Response | 'hold';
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
        messages: {
          candidates: copy,
          common: messages.common,
          states: messages.states,
        },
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
  cardHeld.length = 0;
  cardReply = () => json(card);
  reply = (filter, cursor) =>
    filter === 'stages' ? json(STAGES) : json(cursor === 'c1' ? SECOND : FIRST);
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), 'https://example.org');
    if (!url.pathname.endsWith('/history')) {
      const answer = cardReply();
      return answer === 'hold'
        ? new Promise<Response>((resolve) => cardHeld.push(resolve))
        : answer;
    }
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
    for (const resolve of cardHeld.splice(0)) resolve(json(card));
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
      ['H2', copy.history.title],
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

  it('offers «Коментарі» last and asks the server for that filter [D232]', async () => {
    reply = (filter) =>
      json(
        filter === 'comments'
          ? pageOf(
              [
                {
                  id: '31',
                  at: '2026-12-05T09:00:00.000Z',
                  type: 'comment.added',
                },
              ],
              null,
            )
          : FIRST,
      );
    mount();
    await rowsReady(3);
    expect(screen.getAllByRole('radio').at(-1)!.textContent).toBe(
      copy.history.filters.comments,
    );
    fireEvent.click(
      screen.getByRole('radio', { name: copy.history.filters.comments }),
    );
    await screen.findByText(copy.history.events.commentAdded);
    expect(ids()).toEqual(['31']);
    expect(requests.at(-1)).toEqual({ filter: 'comments', cursor: null });
  });

  it('shows a skeleton while loading and no rows', async () => {
    reply = () => 'hold';
    mount();
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe(messages.states.loading);
    expect(screen.getAllByRole('status')).toHaveLength(1);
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

  it('offers a first-page reset only for an invalid cursor', async () => {
    mount();
    await rowsReady(3);
    reply = (_filter, cursor) =>
      cursor
        ? json(
            {
              code: 'VALIDATION_FAILED',
              errors: [{ path: 'query.cursor', code: 'custom' }],
            },
            400,
          )
        : json(FIRST);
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
    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(requests.slice(before).every((item) => item.cursor === null)).toBe(
      true,
    );
    await rowsReady(3);
    expect(ids()).toEqual(['5', '4', '3']);
  });

  it('offers a plain retry for a 400 that is not about the cursor', async () => {
    mount();
    await rowsReady(3);
    reply = (_filter, cursor) =>
      cursor
        ? json(
            {
              code: 'VALIDATION_FAILED',
              errors: [{ path: 'query.filter', code: 'custom' }],
            },
            400,
          )
        : json(FIRST);
    fireEvent.click(
      screen.getByRole('button', { name: copy.history.loadMore }),
    );
    await screen.findByRole('button', { name: copy.history.retry });
    expect(
      screen.queryByRole('button', { name: copy.history.reset }),
    ).toBeNull();
  });

  it('keeps rows and shows a compact retry when a background refetch fails', async () => {
    mount();
    await rowsReady(3);
    reply = () => json({ code: 'INTERNAL' }, 500);
    await act(async () => {
      await latest?.refetchQueries({
        queryKey: candidateHistoryQuery(ID, 'all').queryKey,
        exact: true,
      });
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(copy.history.error);
    expect(ids()).toEqual(['5', '4', '3']);
    reply = () => json(FIRST);
    fireEvent.click(
      within(alert).getByRole('button', { name: copy.history.retry }),
    );
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(ids()).toEqual(['5', '4', '3']);
  });

  it('moves focus to the first new row when the load-more button goes away', async () => {
    mount();
    await rowsReady(3);
    const button = screen.getByRole('button', { name: copy.history.loadMore });
    button.focus();
    fireEvent.click(button);
    await rowsReady(5);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-event-id')).toBe('2'),
    );
  });

  it('moves focus to the first new row after a successful next-page retry', async () => {
    mount();
    await rowsReady(3);
    reply = (_filter, cursor) =>
      cursor ? json({ code: 'INTERNAL' }, 500) : json(FIRST);
    fireEvent.click(
      screen.getByRole('button', { name: copy.history.loadMore }),
    );
    const retry = await screen.findByRole('button', {
      name: copy.history.retry,
    });
    retry.focus();
    reply = () => json(SECOND);
    fireEvent.click(retry);
    await rowsReady(5);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-event-id')).toBe('2'),
    );
  });

  it('does not steal focus the user already moved elsewhere', async () => {
    mount();
    await rowsReady(3);
    const radio = screen.getByRole('radio', { name: copy.history.filters.all });
    const button = screen.getByRole('button', { name: copy.history.loadMore });
    button.focus();
    fireEvent.click(button);
    radio.focus();
    await rowsReady(5);
    expect(document.activeElement).toBe(radio);
  });

  async function denyCard(status = 404, code = 'NOT_FOUND') {
    cardReply = () => json({ code }, status);
    await act(async () => {
      await latest
        ?.fetchQuery({ ...candidateCardQuery(ID), retry: false })
        .catch((error: unknown) => expect(error).toBeInstanceOf(ApiError));
    });
  }
  async function releaseHeld(page = FIRST) {
    await act(async () => {
      for (const resolve of held.splice(0)) resolve(json(page));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('paints nothing once the gate closes and never paints a held late first page', async () => {
    reply = () => 'hold';
    mount();
    await screen.findByRole('status');
    await denyCard();
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(document.body.textContent).toBe('');
    await releaseHeld();
    expect(ids()).toHaveLength(0);
    expect(document.body.textContent).toBe('');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('never paints a held next page that resolves after denial', async () => {
    mount();
    await rowsReady(3);
    reply = (_filter, cursor) => (cursor ? 'hold' : json(FIRST));
    fireEvent.click(
      screen.getByRole('button', { name: copy.history.loadMore }),
    );
    await waitFor(() => expect(held).toHaveLength(1));
    await denyCard(403, 'FORBIDDEN');
    await waitFor(() => expect(ids()).toHaveLength(0));
    await releaseHeld(SECOND);
    expect(ids()).toHaveLength(0);
    expect(document.body.textContent).toBe('');
  });

  it('never paints a held filter-change result that resolves after denial', async () => {
    mount();
    await rowsReady(3);
    reply = (filter) => (filter === 'stages' ? 'hold' : json(FIRST));
    fireEvent.click(
      screen.getByRole('radio', { name: copy.history.filters.stages }),
    );
    await waitFor(() => expect(held).toHaveLength(1));
    await denyCard();
    await waitFor(() => expect(ids()).toHaveLength(0));
    await releaseHeld(STAGES);
    expect(ids()).toHaveLength(0);
    expect(document.body.textContent).toBe('');
  });

  it('paints no row from a history result that arrives while the card read is still pending', async () => {
    cardReply = () => 'hold';
    mount();
    await waitFor(() => expect(held).toHaveLength(0));
    await waitFor(() => expect(cardHeld).toHaveLength(1));
    await screen.findByRole('status');
    await act(async () => {
      await latest?.prefetchInfiniteQuery(candidateHistoryQuery(ID, 'all'));
    });
    expect(ids()).toHaveLength(0);
    await act(async () => {
      for (const resolve of cardHeld.splice(0)) resolve(json(card));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await rowsReady(3);
  });

  it('removes rows already painted when a later read is denied', async () => {
    mount();
    await rowsReady(3);
    await denyCard(403, 'FORBIDDEN');
    await waitFor(() => expect(ids()).toHaveLength(0));
    expect(document.body.textContent).toBe('');
  });
});
