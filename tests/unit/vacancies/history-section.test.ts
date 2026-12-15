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
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VacancyHistory } from '@/components/vacancies/vacancy-history';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import { effectiveGrantSchema } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const text = messages.vacancies.history;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VACANCY = uuid(1);
const GRANTS: Me['grants'] = [
  effectiveGrantSchema.parse({
    permission: 'vacancy.read',
    scope: 'VERTICAL',
    stage: null,
    verticalIds: [uuid(2)],
  }),
];
const base = (n: number) => ({
  id: String(n),
  occurredAt: '2026-11-20T08:00:00.000Z',
  actor: { id: uuid(3), fullName: 'Андрій Бондар', isActive: false },
});
const added = {
  ...base(2),
  type: 'application.created',
  candidate: {
    id: uuid(200),
    applicationId: uuid(100),
    fullName: 'Олена Шевчук',
  },
};
const created = { ...base(1), type: 'vacancy.created' };

let replies: (search: URLSearchParams) => Response;
const fetchMock = vi.fn<typeof fetch>();
const pages = (search: URLSearchParams) =>
  search.get('cursor')
    ? Response.json({ items: [created], nextCursor: null })
    : Response.json({ items: [added], nextCursor: 'next' });

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  replies = pages;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input) =>
    replies(new URL(String(input), 'http://localhost').searchParams),
  );
  vi.stubGlobal('fetch', fetchMock);
  router.refresh.mockReset();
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
        messages,
        children: createElement(VacancyHistory, {
          id: VACANCY,
          grants: GRANTS,
        }),
      }),
    }),
  );

describe('vacancy history on the card [STORY-VAC-04-5]', () => {
  it('links the candidate on the application and appends the next page', async () => {
    mount();
    const link = await screen.findByRole('link', {
      name: 'Картка кандидата: Олена Шевчук',
    });
    expect(link.getAttribute('href')).toBe(
      `/candidates/${uuid(200)}?app=${uuid(100)}`,
    );
    expect(screen.getByText('Андрій Бондар (неактивний)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: text.loadMore }));
    await screen.findByText('Вакансію створено');
    expect(screen.queryByRole('button', { name: text.loadMore })).toBeNull();
  });

  it('shows the empty state', async () => {
    replies = () => Response.json({ items: [], nextCursor: null });
    mount();
    await screen.findByText(text.empty);
  });

  it('offers a retry after a failed read', async () => {
    replies = () => Response.json({ code: 'INTERNAL' }, { status: 500 });
    mount();
    await screen.findByText(text.error);
    replies = pages;
    fireEvent.click(screen.getByRole('button', { name: text.retry }));
    await screen.findByText('Кандидата додано до вакансії');
  });

  it('clears the events and refreshes the page when the vacancy is no longer readable', async () => {
    mount();
    await screen.findByText('Кандидата додано до вакансії');
    replies = () => Response.json({ code: 'NOT_FOUND' }, { status: 404 });
    await act(async () => {
      await client.invalidateQueries({
        queryKey: queryKeys.vacancyHistory(VACANCY),
      });
    });
    await screen.findByText(text.unavailable);
    expect(screen.queryByText('Кандидата додано до вакансії')).toBeNull();
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  });
});
