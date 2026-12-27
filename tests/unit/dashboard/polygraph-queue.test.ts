import {
  infiniteQueryOptions,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PolygraphQueue from '@/components/home/polygraph-queue';
import type {
  PolygraphQueue as Page,
  PolygraphQueueItem,
} from '@/lib/schemas/polygraph-queue';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';

const source = vi.hoisted(
  (): { load: (cursor: string | null) => Promise<unknown> } => ({
    load: () => Promise.resolve(null),
  }),
);
vi.mock('@/lib/queries/polygraph-queue', () => ({
  polygraphQueueQuery: () =>
    infiniteQueryOptions({
      queryKey: ['tasks', 'me', 'polygraph-queue'],
      initialPageParam: null as string | null,
      queryFn: ({ pageParam }) => source.load(pageParam) as Promise<Page>,
      getNextPageParam: (page) => page.nextCursor,
      retry: false,
    }),
}));

const item = (
  n: number,
  overrides: Partial<PolygraphQueueItem> = {},
): PolygraphQueueItem => ({
  applicationId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateId: `11111111-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateName: `Кандидат ${n}`,
  vacancyNumber: 'V-0012',
  vacancyTitle: 'Медіабаєр',
  state: 'UNASSIGNED',
  scheduledAt: null,
  hrName: null,
  ...overrides,
});
const page = (overrides: Partial<Page> = {}): Page => ({
  items: [],
  nextCursor: null,
  emptyReason: null,
  ...overrides,
});

function show() {
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client: new QueryClient(),
        children: createElement(PolygraphQueue),
      }),
    }),
  );
}

afterEach(cleanup);

describe('«Поліграф» block on «Головна» [UI-01, D252, D256]', () => {
  it('shows name, vacancy, state, Kyiv time and HR on a row that opens the card', async () => {
    source.load = () =>
      Promise.resolve(
        page({
          items: [
            item(1, {
              state: 'AWAITING_REVIEW',
              scheduledAt: '2027-01-14T09:00:00.000Z',
              hrName: 'Ірина Коваль',
            }),
            item(2),
            item(3, { state: 'ASSIGNED', hrName: 'Ірина Коваль' }),
          ],
        }),
      );
    show();
    const rows = await screen.findAllByRole('listitem');
    expect(rows[0]!.textContent).toContain('V-0012 · Медіабаєр');
    expect(rows[0]!.textContent).toContain(
      'Очікує перевірки керівником HR · 14.01.2027',
    );
    expect(rows[0]!.textContent).toContain('11:00 · Ірина Коваль');
    expect(rows[1]!.textContent).toBe(
      'Кандидат 2V-0012 · МедіабаєрНе призначено',
    );
    expect(rows[2]!.textContent).toContain('Не призначено · Ірина Коваль');
    expect(screen.getAllByRole('link')[0]!.getAttribute('href')).toBe(
      '/candidates/11111111-0000-4000-8000-000000000001?app=00000000-0000-4000-8000-000000000001',
    );
  });

  it.each([
    ['NONE_AT_STAGE', 'Немає кандидатів на етапі поліграфа'],
    ['NOTHING_TO_REVIEW', 'Немає результатів на перевірку'],
    ['NONE_ASSIGNED', 'Немає поліграфів, призначених вам'],
  ] as const)('shows the empty text of %s', async (emptyReason, text) => {
    source.load = () => Promise.resolve(page({ emptyReason }));
    show();
    await screen.findByText(text);
  });

  it('loads the next page with the cursor', async () => {
    source.load = (cursor) =>
      Promise.resolve(
        cursor
          ? page({ items: [item(2)] })
          : page({ items: [item(1)], nextCursor: 'next' }),
      );
    show();
    fireEvent.click(
      await screen.findByRole('button', {
        name: messages.dashboard.tasks.showMore,
      }),
    );
    await screen.findByText('Кандидат 2');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers a retry after a failed load', async () => {
    source.load = () => Promise.reject(new Error('offline'));
    show();
    const retry = await screen.findByRole('button');
    source.load = () => Promise.resolve(page());
    fireEvent.click(retry);
    await screen.findByText('Немає кандидатів на етапі поліграфа');
  });

  it('is refreshed together with the tasks after a polygraph write', async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.polygraphQueue(), { pages: [] });
    await client.invalidateQueries({ queryKey: queryKeys.tasksMe() });
    expect(
      client.getQueryState(queryKeys.polygraphQueue())?.isInvalidated,
    ).toBe(true);
  });
});
