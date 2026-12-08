import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, Suspense, useSyncExternalStore } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { CandidatesView } from '@/components/candidates/candidates-view';
import { candidateFilterOptionsQuery } from '@/lib/queries/candidates';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import messages from '../../../messages/uk.json' with { type: 'json' };

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => {
  const listeners = new Set<() => void>();
  const original = window.history.replaceState.bind(window.history);
  window.history.replaceState = (...args) => {
    original(...args);
    for (const listener of listeners) listener();
  };
  return {
    useRouter: () => ({ refresh }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
          () => window.location.search,
          () => '',
        ),
      ),
  };
});

const copy = messages.candidates.list;
const ID = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const grants: Me['grants'] = [
  'candidate.read',
  'candidate.contacts.read',
  'application.read',
  'vacancy.read',
].map((permission) => ({
  permission,
  scope: 'VERTICAL',
  stage: null,
  verticalIds: [ID],
}));
const item = (id: string, fullName: string) => ({
  id,
  publicNo: '1',
  fullName,
  currentTitle: null,
  currentCompany: null,
  owner: { id: ID, fullName: 'Відповідальний', isActive: true },
  sourceChannel: null,
  tags: [],
  applications: [],
  lastActivityAt: '2026-12-04T00:00:00.000Z',
  status: 'POOL',
});
const base = (nextCursor: string | null) => ({
  items: [item(ID, 'Базовий кандидат')],
  nextCursor,
});
const options = {
  verticals: [{ id: ID, name: 'Тестова вертикаль' }],
  owners: [],
  vacancies: [],
};
const twoVerticals = {
  ...options,
  verticals: [...options.verticals, { id: OTHER, name: 'Інша вертикаль' }],
};
let optionsBody: typeof options = options;
type Read = 'list' | 'search' | 'options' | 'next';
const readOf = (url: string, init?: RequestInit): Read =>
  url.endsWith('filter-options')
    ? 'options'
    : url.endsWith('/search')
      ? 'search'
      : String(init?.body).includes('sealed_next') || url.includes('cursor=')
        ? 'next'
        : 'list';
const held: { read: Read; resolve: (response: Response) => void }[] = [];
let hold: Read | null = null;
let failing: { read: Read; status: number; code: string } | null = null;
let cursor: string | null = null;
let emptyList = false;
const bodies: { read: Read; url: string; body: string }[] = [];
const fetchMock = vi.fn<typeof fetch>();
let client: QueryClient;

const response = (read: Read, body: string) =>
  Response.json(
    read === 'options'
      ? optionsBody
      : read === 'next'
        ? { items: [item(OTHER, 'Другий кандидат')], nextCursor: null }
        : read === 'search'
          ? {
              items: [
                item(
                  OTHER,
                  body.includes('другий') ? 'Другий пошук' : 'Перший пошук',
                ),
              ],
              nextCursor: null,
            }
          : {
              ...base(cursor),
              items: emptyList
                ? []
                : body.includes('ownerId')
                  ? [item(OTHER, 'Фільтрований кандидат')]
                  : base(cursor).items,
            },
  );

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
  held.length = 0;
  bodies.length = 0;
  hold = null;
  failing = null;
  cursor = null;
  emptyList = false;
  optionsBody = options;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fetchMock.mockImplementation((url, init) => {
    const read = readOf(String(url), init);
    const body = String(init?.body ?? '') + String(url);
    bodies.push({ read, url: String(url), body });
    if (failing?.read === read)
      return Promise.resolve(
        Response.json({ code: failing.code }, { status: failing.status }),
      );
    if (hold === read)
      return new Promise<Response>((resolve) => held.push({ read, resolve }));
    return Promise.resolve(response(read, body));
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(async () => {
  cleanup();
  await act(async () => {
    for (const request of held.splice(0))
      request.resolve(response(request.read, ''));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  client.clear();
  vi.unstubAllGlobals();
});

const view = (patch: { canFilterPool?: boolean } = {}) =>
  render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: {
          common: messages.common,
          errors: messages.errors,
          states: messages.states,
          candidates: messages.candidates,
        },
        children: createElement(
          Suspense,
          { fallback: 'page fallback' },
          createElement(CandidatesView, {
            grants,
            canSearchContacts: true,
            canFilterPool: patch.canFilterPool ?? true,
          }),
        ),
      }),
    }),
  );
const navigate = async (search: string) => {
  await act(async () => {
    window.history.replaceState(null, '', search ? `?${search}` : '/');
  });
};
const search = (value: string) =>
  fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
const listReads = () => bodies.filter((entry) => entry.read !== 'options');

describe('candidate list consumer [C1-R2-B3]', () => {
  it('paints rows only after the list and options reads pass', async () => {
    hold = 'options';
    view();
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    await act(async () => {
      held
        .splice(0)
        .forEach((request) => request.resolve(response('options', '')));
    });
    await screen.findByText('Базовий кандидат');
  });

  it.each([
    ['list', 'options'],
    ['options', 'list'],
  ] as const)(
    'a %s read held across a %s denial closes the view and its late result never paints',
    async (pending, rejected) => {
      hold = pending;
      failing = { read: rejected, status: 403, code: 'FORBIDDEN' };
      view();
      await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
      await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());
      await act(async () => {
        for (const request of held.splice(0))
          request.resolve(response(request.read, ''));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(
        screen.queryByText(/Базовий кандидат|Тестова вертикаль/),
      ).toBeNull();
      expect(
        client.getQueryCache().findAll({ queryKey: queryKeys.candidatesAll() }),
      ).toHaveLength(0);
      expect(refresh).toHaveBeenCalledOnce();
    },
  );

  it('a search denial closes the view and a late result of the previous generation never paints', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    hold = 'search';
    search('перший запит');
    await settle();
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    failing = { read: 'options', status: 403, code: 'FORBIDDEN' };
    await act(async () => {
      await client
        .fetchQuery({
          ...candidateFilterOptionsQuery(),
          staleTime: 0,
          retry: false,
        })
        .catch(() => undefined);
    });
    await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());
    await act(async () => {
      for (const request of held.splice(0))
        request.resolve(response(request.read, 'перший'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByText(/Базовий кандидат|Перший пошук/)).toBeNull();
    expect(
      client.getQueryCache().findAll({ queryKey: queryKeys.candidatesAll() }),
    ).toHaveLength(0);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('a denied search request itself closes the view', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    failing = { read: 'search', status: 404, code: 'NOT_FOUND' };
    search('перший запит');
    await settle();
    await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());
    expect(screen.queryByText(/Базовий кандидат|Перший пошук/)).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('a filter change never shows old rows while the new generation loads', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    hold = 'list';
    await navigate(`owner=${OTHER}`);
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    await act(async () => {
      held
        .splice(0)
        .forEach((request) => request.resolve(response('list', 'ownerId')));
    });
    await screen.findByText('Фільтрований кандидат');
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
  });

  it('a search change never shows the previous search rows', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    search('перший запит');
    await settle();
    await screen.findByText('Перший пошук');
    hold = 'search';
    search('другий запит');
    await settle();
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.queryByText('Перший пошук')).toBeNull();
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    await act(async () => {
      held
        .splice(0)
        .forEach((request) => request.resolve(response('search', 'другий')));
    });
    await screen.findByText('Другий пошук');
  });

  it('a next-page failure after success offers retry that recovers on the same cursor', async () => {
    cursor = 'sealed_next';
    view();
    await screen.findByText('Базовий кандидат');
    failing = { read: 'next', status: 422, code: 'VALIDATION_ERROR' };
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(copy.loadMore) }),
    );
    const retry = await screen.findByRole('button', {
      name: messages.common.retry,
    });
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    const listBefore = bodies.filter((entry) => entry.read === 'list').length;
    failing = null;
    fireEvent.click(retry);
    await screen.findByText('Другий кандидат');
    const nextReads = bodies.filter((entry) => entry.read === 'next');
    expect(nextReads).toHaveLength(2);
    for (const entry of nextReads) expect(entry.body).toContain('sealed_next');
    expect(bodies.filter((entry) => entry.read === 'list')).toHaveLength(
      listBefore,
    );
  });

  it('an options refetch failure after success offers retry that recovers', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    failing = { read: 'options', status: 422, code: 'VALIDATION_ERROR' };
    await act(async () => {
      await client
        .fetchQuery({
          ...candidateFilterOptionsQuery(),
          staleTime: 0,
          retry: false,
        })
        .catch(() => undefined);
    });
    const retry = await screen.findByRole('button', {
      name: messages.common.retry,
    });
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain(
      copy.optionsFailed.title,
    );
    expect(screen.getByRole('searchbox')).toBeTruthy();
    expect(screen.getAllByRole('combobox').length).toBeGreaterThanOrEqual(3);
    failing = null;
    fireEvent.click(retry);
    await screen.findByText('Базовий кандидат');
    expect(
      screen.queryByRole('button', { name: messages.common.retry }),
    ).toBeNull();
  });

  it('retry of a failed list uses the live generation', async () => {
    failing = { read: 'list', status: 422, code: 'VALIDATION_ERROR' };
    await navigate(`owner=${OTHER}`);
    view();
    const retry = await screen.findByRole('button', {
      name: /спробувати ще раз/i,
    });
    const before = listReads().length;
    failing = null;
    fireEvent.click(retry);
    await screen.findByText('Фільтрований кандидат');
    const retried = listReads().slice(before);
    expect(retried).toHaveLength(1);
    expect(retried[0]?.body).toContain(OTHER);
  });

  it('reset does not restore the previous cursor or pages', async () => {
    cursor = 'sealed_next';
    view();
    await screen.findByText('Базовий кандидат');
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(copy.loadMore) }),
    );
    await screen.findByText('Другий кандидат');
    await navigate(`owner=${OTHER}`);
    await screen.findByText('Фільтрований кандидат');
    const nextBefore = bodies.filter((entry) => entry.read === 'next').length;
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.resetFilters }));
    });
    await screen.findByText('Базовий кандидат');
    expect(screen.queryByText('Другий кандидат')).toBeNull();
    expect(bodies.filter((entry) => entry.read === 'next')).toHaveLength(
      nextBefore,
    );
  });

  it('a too-short search starts no request and shows no rows', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    const before = bodies.length;
    search('а');
    await settle();
    expect(bodies).toHaveLength(before);
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    expect(screen.queryByText(copy.empty.title)).toBeNull();
  });

  it('explains a blocked search in the results area, reserves the hint line and resets the input', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    search('а');
    await settle();
    expect(screen.getByText(copy.searchBlocked.title)).toBeTruthy();
    expect(screen.getByText(copy.searchBlocked.tooShort)).toBeTruthy();
    const hint = document.getElementById('candidates-search-hint');
    expect(hint?.textContent).toBe(
      'Введіть щонайменше 3 символи, для телефону — 5 цифр.',
    );
    expect(hint?.classList.contains('min-h-5')).toBe(true);
    expect(screen.queryByText(/^Показано/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.resetFilters }));
    await settle();
    await screen.findByText('Базовий кандидат');
    expect(screen.getByRole('searchbox').getAttribute('value')).toBe('');
    expect(screen.queryByText(copy.searchBlocked.title)).toBeNull();
    expect(
      document.getElementById('candidates-search-hint')?.classList,
    ).toBeTruthy();
  });

  it('shows one reset in the toolbar for a filtered empty result and no count under it', async () => {
    emptyList = true;
    await navigate(`owner=${OTHER}`);
    view();
    await screen.findByText(copy.filteredEmpty.title);
    const resets = screen.getAllByRole('button', { name: copy.resetFilters });
    expect(resets).toHaveLength(1);
    expect(resets[0]?.closest('[data-slot="filter-bar"]')).not.toBeNull();
    expect(resets[0]?.closest('[data-slot="filter-bar-results"]')).toBeNull();
    expect(screen.queryByText(/^Показано/)).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('closes a denied view with one not-found heading and the way back to the start', async () => {
    failing = { read: 'list', status: 404, code: 'NOT_FOUND' };
    view();
    const heading = await screen.findByRole('heading', {
      level: 1,
      name: messages.errors.notFoundTitle,
    });
    expect(heading).toBeTruthy();
    const link = screen.getByRole('link', { name: messages.states.toStart });
    expect(link.getAttribute('href')).toBe('/');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('keeps the vertical filter while the list of a new generation loads or fails', async () => {
    optionsBody = twoVerticals;
    view();
    await screen.findByText('Базовий кандидат');
    expect(
      screen.getByRole('combobox', { name: copy.filterVertical }),
    ).toBeTruthy();
    hold = 'list';
    await navigate(`owner=${OTHER}`);
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    expect(
      screen.getByRole('combobox', { name: copy.filterVertical }),
    ).toBeTruthy();
    await act(async () => {
      held
        .splice(0)
        .forEach((request) => request.resolve(response('list', 'ownerId')));
    });
    await screen.findByText('Фільтрований кандидат');
    hold = null;
    failing = { read: 'list', status: 422, code: 'VALIDATION_ERROR' };
    await navigate(`owner=${OTHER}&source=LINKEDIN`);
    await screen.findByRole('button', { name: messages.common.retry });
    expect(
      screen.getByRole('combobox', { name: copy.filterVertical }),
    ).toBeTruthy();
  });
  it('keeps the vertical filter while a new search generation re-reads the options, then shows a retry if they fail', async () => {
    optionsBody = twoVerticals;
    view();
    await screen.findByText('Базовий кандидат');
    hold = 'options';
    search('Мельник');
    await settle();
    await waitFor(() => expect(held).toHaveLength(1));
    expect(
      screen.getByRole('combobox', { name: copy.filterVertical }),
    ).toBeTruthy();
    await act(async () => {
      held
        .splice(0)
        .forEach((request) => request.resolve(response('options', '')));
    });
    await screen.findByText('Перший пошук');
    hold = null;
    failing = { read: 'options', status: 422, code: 'VALIDATION_ERROR' };
    search('Мельник Іван');
    await settle();
    await screen.findByRole('button', { name: messages.common.retry });
    expect(screen.getByRole('alert').textContent).toContain(
      copy.optionsFailed.title,
    );
    expect(
      screen.getByRole('combobox', { name: copy.filterVertical }),
    ).toBeTruthy();
  });
  it('opens the phone filter sheet and leaves the list and the options reads untouched', async () => {
    view();
    await screen.findByText('Базовий кандидат');
    const reads = bodies.length;
    fireEvent.click(screen.getByRole('button', { name: copy.filtersButton }));
    await screen.findByRole('dialog', { name: copy.filtersSheet.title });
    await settle();
    expect(screen.queryByText('page fallback')).toBeNull();
    expect(screen.getByText('Базовий кандидат')).toBeTruthy();
    expect(bodies).toHaveLength(reads);
  });
});
