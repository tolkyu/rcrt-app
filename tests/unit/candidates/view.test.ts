// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandidatesView } from '@/components/candidates/candidates-view';
import { candidatesQuery } from '@/lib/queries/candidates';
import { makeQueryClient } from '@/lib/query-client';
import type { CandidateListItem, CandidatePage } from '@/lib/schemas/candidate';
import type { DenialPage } from '@/lib/vacancy-denial';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const OWNER = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const text = messages.candidates.list;
const item = (index: number): CandidateListItem => ({
  id: `0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c${String(index).padStart(2, '0')}`,
  publicNo: String(index + 1),
  fullName: `Кандидат ${index}`,
  currentTitle: null,
  currentCompany: null,
  owner: { id: OWNER, fullName: 'Оксана Кравець', isActive: true },
  sourceChannel: null,
  tags: [],
  applications: [],
  lastActivityAt: '2026-11-19T10:00:00.000Z',
});
const firstPage: CandidatePage = { items: [item(1)], nextCursor: 'sealed-1' };
const options = { verticals: [], owners: [], vacancies: [] };

interface Call {
  method: string;
  path: string;
  body: unknown;
}
const calls: Call[] = [];
let respond: (call: Call) => Response;
const problem = (status: number, code: string) =>
  Response.json({ code }, { status });

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

let client: QueryClient;
let replace: ReturnType<typeof vi.fn<(href: string) => void>>;
let storage: ReturnType<typeof memoryStorage>;

function mount(
  props: { canSearchContacts?: boolean; canFilterPool?: boolean } = {},
  seeded = true,
) {
  storage = memoryStorage();
  replace = vi.fn<(href: string) => void>();
  const page: DenialPage = {
    href: () => window.location.href,
    storage: () => storage,
    replace,
  };
  client = makeQueryClient(page);
  client.setDefaultOptions({
    queries: { ...client.getDefaultOptions().queries, retryDelay: 0 },
  });
  client.setQueryData(['candidates', 'filterOptions'], options);
  if (seeded)
    client.setQueryData(candidatesQuery({}).queryKey, {
      pages: [firstPage],
      pageParams: [null],
    });
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: {
        candidates: messages.candidates,
        common: messages.common,
        states: messages.states,
        shell: messages.shell,
      },
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(CandidatesView, {
          canSearchContacts: props.canSearchContacts ?? true,
          canFilterPool: props.canFilterPool ?? true,
        }),
      }),
    }),
  );
}
const searchBox = () => screen.getByLabelText(text.searchLabel);
const searches = () =>
  calls.filter((call) => call.path.startsWith('/api/v1/candidates/search'));

beforeEach(() => {
  calls.length = 0;
  window.history.replaceState(null, '', '/candidates');
  window.sessionStorage.clear();
  window.localStorage.clear();
  respond = (call) =>
    call.path.includes('/search')
      ? Response.json({ items: [item(2)], nextCursor: null })
      : call.path.includes('filter-options')
        ? Response.json(options)
        : Response.json({ items: [item(3)], nextCursor: null });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const call: Call = {
        method: init?.method ?? 'GET',
        path: String(input),
        body:
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      return respond(call);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('search text never persists [ADR-021 B-6, D143]', () => {
  it('goes only in a POST body; the URL, storage, history and cache keys never hold it', async () => {
    mount();
    fireEvent.change(searchBox(), { target: { value: 'Мельник' } });
    await waitFor(() => expect(searches()).toHaveLength(1));
    expect(searches()[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/candidates/search',
      body: { q: 'Мельник', filters: {} },
    });
    expect(
      calls.filter((call) => call.method === 'GET' && /М|%D0/i.test(call.path)),
    ).toEqual([]);
    expect(window.location.search + window.location.href).not.toContain(
      encodeURIComponent('Мельник'),
    );
    expect(window.location.href).not.toContain('Мельник');
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(
      'Мельник',
    );
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('Мельник');
    expect(storage.getItem('vacancy-denial-reload')).toBeNull();
    const keys = client
      .getQueryCache()
      .getAll()
      .map((query) => JSON.stringify(query.queryKey));
    expect(keys.some((key) => key.includes('search'))).toBe(true);
    expect(keys.join()).not.toContain('Мельник');
    expect(await screen.findAllByText('Кандидат 2')).not.toHaveLength(0);
  });

  it('is empty again after a remount (reload does not restore it)', async () => {
    const view = mount();
    fireEvent.change(searchBox(), { target: { value: 'Мельник' } });
    await waitFor(() => expect(searches()).toHaveLength(1));
    view.unmount();
    mount();
    expect((searchBox() as HTMLInputElement).value).toBe('');
  });

  it('turns off autofill and form history for the box', () => {
    mount();
    const box = searchBox();
    expect(box.getAttribute('autocomplete')).toBe('off');
    expect(box.getAttribute('name')).toBeNull();
  });
});

describe('too short a text sends nothing [D143]', () => {
  it.each(['Ме', '1234', '@a'])(
    'shows the hint and keeps the list for %j',
    async (value) => {
      mount();
      fireEvent.change(searchBox(), { target: { value } });
      expect(await screen.findByText(text.searchTooShort)).toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(searches()).toEqual([]);
      expect(screen.getAllByText('Кандидат 1').length).toBeGreaterThan(0);
    },
  );
});

describe('placeholder follows the contacts grant [D143, D20]', () => {
  it('names email and phone only for callers who may search contacts', () => {
    mount({ canSearchContacts: true });
    expect(searchBox().getAttribute('placeholder')).toBe(
      text.searchPlaceholder,
    );
    cleanup();
    mount({ canSearchContacts: false });
    expect(searchBox().getAttribute('placeholder')).toBe(
      text.searchPlaceholderName,
    );
  });
});

describe('«Лише резерв» [D142 pool status]', () => {
  it('is offered only to callers who see pool status', () => {
    mount({ canFilterPool: true });
    expect(screen.getByLabelText(text.filterPool)).toBeTruthy();
    cleanup();
    mount({ canFilterPool: false });
    expect(screen.queryByLabelText(text.filterPool)).toBeNull();
  });

  it('writes the filter to the URL and nothing else', async () => {
    mount({ canFilterPool: true });
    await userEvent.click(screen.getByLabelText(text.filterPool));
    expect(window.location.search).toBe('?pool=1');
  });

  it('cleans a shared pool=1 from the URL for a caller without it, without asking the API', async () => {
    window.history.replaceState(null, '', '/candidates?pool=1&stage=NEW');
    mount({ canFilterPool: false }, false);
    await waitFor(() => expect(window.location.search).toBe('?stage=NEW'));
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls.some((call) => call.path.includes('poolOnly'))).toBe(false);
  });
});

describe('failures', () => {
  it('shows a rate-limit message with retry for a search that meets 429', async () => {
    respond = (call) =>
      call.path.includes('/search')
        ? problem(429, 'RATE_LIMITED')
        : Response.json({ items: [], nextCursor: null });
    mount();
    fireEvent.change(searchBox(), { target: { value: 'Мельник' } });
    const alert = await screen.findByText(text.rateLimited);
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    expect(
      screen.getByRole('button', { name: messages.common.retry }),
    ).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it('shows the shared error with retry for a server error and recovers', async () => {
    let failing = true;
    respond = (call) =>
      call.path.includes('/search')
        ? failing
          ? problem(500, 'INTERNAL')
          : Response.json({ items: [item(4)], nextCursor: null })
        : Response.json({ items: [], nextCursor: null });
    mount();
    fireEvent.change(searchBox(), { target: { value: 'Мельник' } });
    const retry = await screen.findByRole(
      'button',
      { name: messages.common.retry },
      { timeout: 4000 },
    );
    failing = false;
    await userEvent.click(retry);
    expect(await screen.findAllByText('Кандидат 4')).not.toHaveLength(0);
  });

  it.each([
    ['404', 404, 'NOT_FOUND'],
    ['withheld grant', 401, 'MFA_REQUIRED'],
  ])(
    'reloads the page once on a list %s so the layout decides',
    async (_name, status, code) => {
      respond = () => problem(status, code);
      window.history.replaceState(null, '', '/candidates?stage=OFFER');
      mount({}, false);
      await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
      expect(replace.mock.calls[0]?.[0]).toBe(window.location.href);
    },
  );

  it('keeps the page and shows the error for a 403 (no reload)', async () => {
    respond = () => problem(403, 'FORBIDDEN');
    mount({}, false);
    expect(
      await screen.findByRole('button', { name: messages.common.retry }),
    ).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('paging and empty states', () => {
  it('loads the next page with the sealed cursor and keeps it out of the URL', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: text.loadMore }));
    await waitFor(() =>
      expect(calls.some((call) => call.path.includes('cursor=sealed-1'))).toBe(
        true,
      ),
    );
    expect(window.location.search).toBe('');
    expect(await screen.findAllByText('Кандидат 3')).not.toHaveLength(0);
  });

  it('pages a search through the POST body', async () => {
    respond = (call) =>
      call.path.includes('/search')
        ? Response.json({
            items: [
              item(call.body && 'cursor' in (call.body as object) ? 6 : 5),
            ],
            nextCursor: (call.body as { cursor?: string }).cursor
              ? null
              : 'sealed-s',
          })
        : Response.json({ items: [], nextCursor: null });
    mount();
    fireEvent.change(searchBox(), { target: { value: 'Мельник' } });
    await screen.findAllByText('Кандидат 5');
    await userEvent.click(screen.getByRole('button', { name: text.loadMore }));
    await screen.findAllByText('Кандидат 6');
    expect(searches().at(-1)?.body).toMatchObject({
      q: 'Мельник',
      cursor: 'sealed-s',
    });
  });

  it('shows the filtered empty state with a reset that clears filters and search', async () => {
    window.history.replaceState(null, '', '/candidates?stage=OFFER');
    respond = () => Response.json({ items: [], nextCursor: null });
    mount({}, false);
    expect(await screen.findByText(messages.common.filters.empty)).toBeTruthy();
    fireEvent.change(searchBox(), { target: { value: 'Мельник' } });
    await userEvent.click(
      screen.getByRole('button', { name: messages.common.filters.reset }),
    );
    expect(window.location.search).toBe('');
    expect((searchBox() as HTMLInputElement).value).toBe('');
  });

  it('shows the plain empty state without filters', async () => {
    respond = () => Response.json({ items: [], nextCursor: null });
    mount({}, false);
    expect(await screen.findByText(text.empty.title)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: messages.common.filters.reset }),
    ).toBeNull();
  });
});
