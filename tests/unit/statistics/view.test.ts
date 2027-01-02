import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatisticsView } from '@/components/statistics/statistics-view';
import { StatisticsTabs } from '@/components/statistics/statistics-tabs';
import { ApiError, apiRequest } from '@/lib/api-client';
import {
  statisticsFunnelQuery,
  statisticsSummaryQuery,
} from '@/lib/queries/statistics';
import type { StatisticsSummary } from '@/lib/schemas/statistics';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => window.location.pathname,
}));
vi.mock('next/link', () => ({
  default: ({ href, ...props }: { href: string }) =>
    createElement('a', { href, ...props }),
}));
vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));

const t = messages.statistics;
const summary: StatisticsSummary = {
  period: {
    from: '2026-12-01',
    to: '2026-12-29',
    previousFrom: '2026-11-01',
    previousTo: '2026-11-29',
  },
  added: { value: 12, previous: 10 },
  hired: { value: 3, previous: 0 },
  passed: { value: 2, previous: 2 },
};
let client: QueryClient;
let read: () => Promise<StatisticsSummary>;
let funnelRead: () => Promise<unknown>;
function mount(tabs = false) {
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: {
        statistics: messages.statistics,
        common: messages.common,
        states: messages.states,
        candidates: messages.candidates,
      },
      onError: (error) => {
        throw error;
      },
      children: createElement(QueryClientProvider, {
        client,
        children: tabs
          ? createElement(StatisticsTabs)
          : createElement(StatisticsView, {
              initialFilters: { period: 'CURRENT_MONTH' },
              initialErrors: [],
              overview: true,
            }),
      }),
    }),
  );
}
beforeEach(() => {
  window.history.replaceState(null, '', '/statistics');
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  read = async () => summary;
  funnelRead = async () => ({ period: summary.period, base: 0, steps: [] });
  vi.mocked(apiRequest).mockImplementation(async (path) => {
    if (path === '/statistics/options')
      return { verticals: [], positions: [], recruiters: [], teamLeads: [] };
    if (path.startsWith('/statistics/overview/funnel')) return funnelRead();
    return read();
  });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

describe('statistics overview UI [STAT-09, VIS-03]', () => {
  it('shows exactly three real KPI cards, echoed comparison, neutral and zero-base changes', async () => {
    mount();
    await screen.findByText(t.cards.added);
    expect(document.querySelectorAll('dt')).toHaveLength(3);
    expect(screen.getByText(t.cards.hired)).not.toBeNull();
    expect(screen.getByText(t.cards.passed)).not.toBeNull();
    expect(screen.getByText(/01.11.2026.*29.11.2026/)).not.toBeNull();
    expect(screen.getByText(/20 %/)).not.toBeNull();
    expect(screen.getByText(t.noComparison)).not.toBeNull();
    expect(screen.getByText('0')).not.toBeNull();
    expect(
      screen.queryByRole('combobox', { name: t.filterLabels.recruiterId }),
    ).toBeNull();
  });
  it('keeps three zero cards and explains an empty period', async () => {
    read = async () => ({
      ...summary,
      added: { value: 0, previous: 0 },
      hired: { value: 0, previous: 0 },
      passed: { value: 0, previous: 0 },
    });
    mount();
    await screen.findAllByText(t.empty);
    expect(document.querySelectorAll('dt')).toHaveLength(3);
    expect(screen.getAllByText('0')).toHaveLength(3);
  });
  it('waits 150 ms before showing card skeletons', async () => {
    read = () => new Promise(() => {});
    mount();
    const loading = screen.getAllByRole('status', { name: t.loading })[0]!;
    expect(loading.children).toHaveLength(0);
    await waitFor(() => expect(loading.children).toHaveLength(3));
  });
  it('retains old numbers and exposes associated field errors after invalid dates', async () => {
    window.history.replaceState(
      null,
      '',
      '/statistics?period=CUSTOM&from=2026-12-10&to=2026-12-19',
    );
    mount();
    await screen.findByText('12');
    read = async () => {
      throw new ApiError(400, 'VALIDATION_ERROR', [
        { path: 'query.from', code: 'after_end' },
      ]);
    };
    fireEvent.submit(screen.getByRole('form', { name: t.filters }));
    await screen.findByText(t.dateErrors.after_end);
    expect(screen.getByLabelText(t.from).getAttribute('aria-invalid')).toBe(
      'true',
    );
    expect(document.activeElement).toBe(screen.getByLabelText(t.from));
    expect(
      document.getElementById(
        screen.getByLabelText(t.from).getAttribute('aria-describedby')!,
      )?.textContent,
    ).toBe(t.dateErrors.after_end);
    expect(screen.getByText('12')).not.toBeNull();
    expect(window.location.search).toContain('from=2026-12-10');
  });
  it('locks duplicate submissions and stores only canonical successful filters in the URL', async () => {
    window.history.replaceState(
      null,
      '',
      '/statistics?period=LAST_MONTH&name=private',
    );
    mount();
    await screen.findByText('12');
    vi.mocked(apiRequest).mockClear();
    const push = vi.spyOn(window.history, 'pushState');
    const form = screen.getByRole('form', { name: t.filters });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    expect(window.location.search).toBe('?period=LAST_MONTH');
    expect(
      vi
        .mocked(apiRequest)
        .mock.calls.filter(([path]) => path.includes('/summary')),
    ).toHaveLength(1);
  });
  it('removes cached numbers after authorization is lost and permits retry', async () => {
    mount();
    await screen.findByText('12');
    read = async () => {
      throw new ApiError(404, 'NOT_FOUND');
    };
    await client.invalidateQueries({
      queryKey: statisticsSummaryQuery({ period: 'CURRENT_MONTH' }).queryKey,
    });
    await screen.findByRole('alert');
    expect(screen.queryByText('12')).toBeNull();
    read = async () => summary;
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    expect(await screen.findByText('12')).not.toBeNull();
  });
  it.each([401, 403, 404])(
    'hides old KPI after apply returns %s and retries the failed draft',
    async (status) => {
      window.history.replaceState(null, '', '/statistics?period=LAST_MONTH');
      mount();
      await screen.findByText('12');
      read = async () => {
        throw new ApiError(status, 'NOT_FOUND');
      };
      fireEvent.submit(screen.getByRole('form', { name: t.filters }));
      await screen.findByRole('alert');
      expect(screen.queryByText('12')).toBeNull();
      expect(window.location.search).toBe('?period=LAST_MONTH');
      read = async () => ({ ...summary, added: { value: 17, previous: 10 } });
      fireEvent.click(
        screen.getByRole('button', { name: messages.common.retry }),
      );
      expect(await screen.findByText('17')).not.toBeNull();
      expect(window.location.search).toBe('?period=LAST_MONTH');
    },
  );
  it('retries the failed filter draft after a transient error instead of refreshing the old period', async () => {
    window.history.replaceState(null, '', '/statistics?period=LAST_MONTH');
    mount();
    await screen.findByText('12');
    read = async () => {
      throw new ApiError(500, 'INTERNAL_ERROR');
    };
    fireEvent.submit(screen.getByRole('form', { name: t.filters }));
    await screen.findByRole('alert', {}, { timeout: 10000 });
    expect(screen.getByText('12')).not.toBeNull();
    expect(window.location.search).toBe('?period=LAST_MONTH');
    vi.mocked(apiRequest).mockClear();
    read = async () => ({ ...summary, added: { value: 17, previous: 10 } });
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    expect(await screen.findByText('17')).not.toBeNull();
    expect(window.location.search).toBe('?period=LAST_MONTH');
    expect(
      vi
        .mocked(apiRequest)
        .mock.calls.filter(([path]) => path.includes('/summary'))
        .every(([path]) => path.includes('period=LAST_MONTH')),
    ).toBe(true);
  });
  it('keeps statistics periods across tabs without leaking bonus-only URL filters', () => {
    window.history.replaceState(
      null,
      '',
      '/statistics?period=YEAR&state=EARNED',
    );
    const view = mount(true);
    expect(
      screen
        .getByRole('link', { name: t.tabs.recruiters })
        .getAttribute('href'),
    ).toBe('/statistics/recruiters?period=YEAR');
    expect(
      screen
        .getByRole('link', { name: t.tabs.overview })
        .getAttribute('aria-current'),
    ).toBe('page');
    window.history.replaceState(null, '', '/statistics/bonuses?state=EARNED');
    view.rerender(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: {
          statistics: messages.statistics,
          common: messages.common,
          states: messages.states,
          candidates: messages.candidates,
        },
        children: createElement(QueryClientProvider, {
          client,
          children: createElement(StatisticsTabs),
        }),
      }),
    );
    expect(
      screen.getByRole('link', { name: t.tabs.overview }).getAttribute('href'),
    ).toBe('/statistics?period=YEAR');
  });
});

describe('cohort funnel UI [STAT-02]', () => {
  it('shows stage counts and whole shares without chips or inaccessible chart-only values', async () => {
    funnelRead = async () => ({
      period: summary.period,
      base: 3,
      steps: [
        { stage: 'NEW', value: 3 },
        { stage: 'OFFER', value: 2 },
      ],
    });
    mount();
    const region = await screen.findByRole('region', { name: t.funnel });
    await waitFor(() => expect(region.querySelectorAll('li')).toHaveLength(2));
    expect(region.textContent).toContain('3 (100 %)');
    expect(region.textContent).toContain('2 (67 %)');
    expect(region.textContent).toContain(messages.candidates.stages.OFFER);
    expect(
      region
        .querySelector('li')
        ?.querySelector('[aria-hidden]')
        ?.getAttribute('class'),
    ).toContain('rounded');
    expect(region.textContent).not.toMatch(/[\u2191\u2193]/);
  });
  it('shows the empty message and no zero bars for an empty cohort', async () => {
    mount();
    const region = await screen.findByRole('region', { name: t.funnel });
    await waitFor(() => expect(region.textContent).toContain(t.empty));
    expect(region.querySelectorAll('li')).toHaveLength(0);
    expect(region.textContent).not.toContain('0 %');
  });
  it('keeps KPI cards when only the funnel fails and retries the funnel', async () => {
    funnelRead = async () => {
      throw new ApiError(404, 'NOT_FOUND');
    };
    mount();
    await screen.findByRole('alert');
    expect(screen.getByText('12')).not.toBeNull();
    funnelRead = async () => ({
      period: summary.period,
      base: 1,
      steps: [{ stage: 'NEW', value: 1 }],
    });
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await screen.findByText('1');
    expect(screen.getByText('12')).not.toBeNull();
  });
  it('clears cached funnel numbers after a denied refetch', async () => {
    funnelRead = async () => ({
      period: summary.period,
      base: 1,
      steps: [{ stage: 'NEW', value: 1 }],
    });
    mount();
    await screen.findByText('1');
    funnelRead = async () => {
      throw new ApiError(404, 'NOT_FOUND');
    };
    await client.invalidateQueries({
      queryKey: statisticsFunnelQuery({ period: 'CURRENT_MONTH' }).queryKey,
    });
    await screen.findByRole('alert');
    expect(screen.queryByText('1')).toBeNull();
    expect(screen.getByText('12')).not.toBeNull();
  });
});
