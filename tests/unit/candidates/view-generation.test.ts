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
import { createElement, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandidatesView } from '@/components/candidates/candidates-view';
import type * as CandidateSearchInput from '@/lib/candidate-search-input';
import type { Me } from '@/lib/schemas/me';
import messages from '../../../messages/uk.json' with { type: 'json' };

const { refresh, collide } = vi.hoisted(() => ({
  refresh: vi.fn(),
  collide: { on: false },
}));
vi.mock('@/lib/candidate-search-input', async (importOriginal) => {
  const original = await importOriginal<typeof CandidateSearchInput>();
  return {
    ...original,
    candidateSearchKey: (q: string) =>
      collide.on ? 'forced-equal-hash' : original.candidateSearchKey(q),
  };
});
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

const ID = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const EMPTY = '00000000-0000-4000-8000-000000000003';
const ORIGIN = 100;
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
const item = (name: string) => ({
  id: ID,
  publicNo: '1',
  fullName: name,
  currentTitle: null,
  currentCompany: null,
  owner: { id: ID, fullName: 'Відповідальний', isActive: true },
  sourceChannel: null,
  tags: [],
  applications: [],
  lastActivityAt: '2026-12-04T00:00:00.000Z',
  status: 'POOL',
});
const options = { verticals: [], owners: [], vacancies: [] };
let client: QueryClient;
let scroll = 500;
const nextPage = { enabled: false, fail: false };
const scrollTo = vi.fn((_x: unknown, y?: number) => {
  if (typeof y === 'number') scroll = y;
});

const rowName = (url: string, body: string) =>
  url.endsWith('/search')
    ? body.includes('другий')
      ? 'Другий пошук'
      : 'Перший пошук'
    : url.includes('owner')
      ? 'Фільтрований кандидат'
      : 'Базовий кандидат';

beforeEach(() => {
  vi.clearAllMocks();
  collide.on = false;
  nextPage.enabled = false;
  nextPage.fail = false;
  scroll = 500;
  window.history.replaceState(null, '', '/');
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('filter-options')) return Response.json(options);
      if (target.includes('cursor='))
        return nextPage.fail
          ? Response.json({ code: 'VALIDATION_ERROR' }, { status: 422 })
          : Response.json({
              items: [{ ...item('Друга сторінка'), id: OTHER }],
              nextCursor: null,
            });
      return Response.json({
        items: target.includes(EMPTY)
          ? []
          : [item(rowName(target, String(init?.body ?? '')))],
        nextCursor: nextPage.enabled ? 'sealed_next' : null,
      });
    }),
  );
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    get: () => scroll,
  });
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  const rect = () => ({
    width: 1200,
    height: 80,
    top: ORIGIN - scroll,
    bottom: ORIGIN + 80 - scroll,
    left: 0,
    right: 1200,
    x: 0,
    y: ORIGIN - scroll,
    toJSON() {},
  });
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(
    () => [rect()] as unknown as DOMRectList,
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => rect() as DOMRect,
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mount = () =>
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
        children: createElement(CandidatesView, {
          grants,
          canSearchContacts: true,
          canFilterPool: true,
        }),
      }),
    }),
  );
const listReady = () =>
  waitFor(() =>
    expect(document.querySelector('[data-list-origin]')).not.toBeNull(),
  );
const search = async (value: string) => {
  fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
};

describe('candidate list generation reset [C1-R2-B3-R1]', () => {
  it('an effective filter change starts the new rows at the list top', async () => {
    mount();
    await screen.findByText('Базовий кандидат');
    await listReady();
    scrollTo.mockClear();
    await act(async () => {
      window.history.replaceState(null, '', `?owner=${OTHER}`);
    });
    await screen.findByText('Фільтрований кандидат');
    await listReady();
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    expect(scrollTo).toHaveBeenCalledWith(0, ORIGIN);
  });

  it('returning to a result set through an empty generation starts it at the list top', async () => {
    mount();
    await screen.findByText('Базовий кандидат');
    await listReady();
    await act(async () => {
      window.history.replaceState(null, '', `?owner=${EMPTY}`);
    });
    await screen.findByText(messages.candidates.list.filteredEmpty.title);
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    scroll = 500;
    scrollTo.mockClear();
    await act(async () => {
      window.history.replaceState(null, '', '/');
    });
    await screen.findByText('Базовий кандидат');
    await listReady();
    expect(scrollTo).toHaveBeenCalledWith(0, ORIGIN);
  });

  it('a retry that remounts the same generation does not reset the scroll', async () => {
    nextPage.enabled = true;
    mount();
    await screen.findByText('Базовий кандидат');
    await listReady();
    nextPage.fail = true;
    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(messages.candidates.list.loadMore),
      }),
    );
    const retry = await screen.findByRole('button', {
      name: messages.common.retry,
    });
    expect(screen.queryByText('Базовий кандидат')).toBeNull();
    nextPage.fail = false;
    scroll = 500;
    scrollTo.mockClear();
    fireEvent.click(retry);
    await screen.findByText('Друга сторінка');
    await listReady();
    expect(scrollTo).not.toHaveBeenCalledWith(0, ORIGIN);
  });

  it('a search change with an equal key hash still starts a new generation at the top', async () => {
    collide.on = true;
    mount();
    await screen.findByText('Базовий кандидат');
    await search('перший запит');
    await screen.findByText('Перший пошук');
    await listReady();
    scroll = 500;
    scrollTo.mockClear();
    await search('другий запит');
    await screen.findByText('Другий пошук');
    await listReady();
    expect(screen.queryByText('Перший пошук')).toBeNull();
    expect(scrollTo).toHaveBeenCalledWith(0, ORIGIN);
  });
});
