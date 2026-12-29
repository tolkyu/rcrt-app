import {
  QueryClient,
  QueryClientProvider,
  queryOptions,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KpiRow, KpiRowLoading } from '@/components/dashboard/kpi-row';
import type { DashboardKpi } from '@/lib/schemas/dashboard';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';

const source = vi.hoisted(() => ({
  load: (): Promise<unknown> => Promise.resolve(null),
}));
vi.mock('@/lib/queries/dashboard', () => ({
  dashboardKpiQuery: () =>
    queryOptions({
      queryKey: ['dashboard', 'kpi'],
      queryFn: () => source.load(),
      retry: false,
    }),
}));

const t = messages.dashboard;
const tiles = t.tiles;

function show() {
  const client = new QueryClient();
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(KpiRow),
      }),
    }),
  );
}

const counts = (kpi: DashboardKpi) => {
  source.load = () => Promise.resolve(kpi);
};

afterEach(cleanup);

describe('KPI row tiles [STORY-UI-01-1, D155]', () => {
  it('shows the four tiles with zero as 0, links only where a list filter is equal, and no «Середній час найму»', async () => {
    counts({
      candidates: 12,
      openVacancies: 0,
      interviews: 3,
      startedThisMonth: 0,
    });
    show();
    const list = await screen.findByRole('list', { name: t.kpiLabel });
    expect(list.querySelectorAll('li')).toHaveLength(4);
    expect(screen.getByText(tiles.candidates).nextSibling?.textContent).toBe(
      '12',
    );
    expect(screen.getByText(tiles.openVacancies).nextSibling?.textContent).toBe(
      '0',
    );
    expect(
      screen.getByText(tiles.startedThisMonth).nextSibling?.textContent,
    ).toBe('0');
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/vacancies?status=OPEN',
      '/candidates?stage=TL_INTERVIEW',
    ]);
    expect(screen.queryByText(/час найму/i)).toBeNull();
  });

  it('leaves out a tile the caller has no grant for', async () => {
    counts({
      candidates: null,
      openVacancies: 4,
      interviews: null,
      startedThisMonth: null,
    });
    show();
    await screen.findByText(tiles.openVacancies);
    expect(screen.queryByText(tiles.candidates)).toBeNull();
    expect(screen.queryByText(tiles.interviews)).toBeNull();
    expect(screen.queryByText(tiles.startedThisMonth)).toBeNull();
  });

  it('shows a loading status first, then an error with a retry inside the row only', async () => {
    source.load = () => Promise.reject(new Error('down'));
    show();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(t.failedTitle);
    counts({
      candidates: 1,
      openVacancies: 1,
      interviews: 1,
      startedThisMonth: 1,
    });
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await screen.findByRole('list', { name: t.kpiLabel })).toBeTruthy();
  });
});

describe('KPI row route skeleton [D311]', () => {
  const loading = (permissions: readonly string[]) => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    client.setQueryData(queryKeys.me(), {
      grants: permissions.map((permission) => ({ permission })),
    });
    return render(
      createElement(QueryClientProvider, {
        client,
        children: createElement(KpiRowLoading),
      }),
    );
  };

  it('shows the skeleton to a viewer who has the row', () => {
    loading(['dashboard.kpi.read']);
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('renders nothing for a viewer without the row', () => {
    expect(loading(['application.read']).container.innerHTML).toBe('');
  });
});
