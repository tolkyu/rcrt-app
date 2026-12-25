// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoutingGroupPanel } from '@/components/vacancies/routing-group-panel';
import { ApiError, apiRequest } from '@/lib/api-client';
import type { RoutingGroup } from '@/lib/schemas/routing-group';
import messages from '@/messages/uk.json';

vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const t = messages.vacancies.routingGroup;
const priority = messages.vacancies.priorityOverride;
const current = '11111111-1111-4111-8111-111111111111';

const row = (no: number, extra: Partial<RoutingGroup['items'][number]>) => ({
  vacancyId: `00000000-0000-4000-8000-${String(no).padStart(12, '0')}`,
  publicNo: no,
  title: 'Медіабаєр',
  teamLeadName: 'Тарас Лисенко',
  priority: 1,
  prioritySource: 'VERTICAL' as const,
  skip: null,
  canOpen: true,
  ...extra,
});

function setup() {
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client: new QueryClient({
          defaultOptions: { queries: { retryDelay: 0 } },
        }),
        children: createElement(RoutingGroupPanel, { vacancyId: current }),
      }),
    }),
  );
}

const answer = (body: RoutingGroup) =>
  vi.mocked(apiRequest).mockResolvedValue(body as never);

describe('routing group panel [ROUTE-01, ROUTE-11]', () => {
  it('marks the present vacancy, shows hints and skip reasons, links only what can be opened', async () => {
    answer({
      autoRouting: true,
      items: [
        row(12, {
          vacancyId: current,
          priority: 0,
          prioritySource: 'VACANCY',
        }),
        row(15, { skip: 'FULL' }),
        row(19, {
          priority: null,
          prioritySource: null,
          skip: 'NO_TEAM_LEAD',
          canOpen: false,
        }),
        row(21, { teamLeadName: null, skip: 'NO_TEAM_LEAD' }),
      ],
    });
    setup();
    const rows = await screen.findAllByRole('listitem');
    const first = within(rows[0]!);
    expect(rows[0]!.getAttribute('aria-current')).toBe('true');
    expect(first.getByText(t.current)).toBeTruthy();
    expect(first.queryByRole('link')).toBeNull();
    expect(within(rows[1]!).getByRole('link')).toBeTruthy();
    expect(first.getByText('П0')).toBeTruthy();
    expect(first.getByText(priority.overridden)).toBeTruthy();
    expect(within(rows[1]!).getByText(priority.inherited)).toBeTruthy();
    expect(within(rows[1]!).getByText(t.full)).toBeTruthy();
    expect(rows[1]!.getAttribute('aria-current')).toBeNull();
    const third = within(rows[2]!);
    expect(third.getByText(priority.none)).toBeTruthy();
    expect(third.getByText(t.inactiveLead)).toBeTruthy();
    expect(third.queryByRole('link')).toBeNull();
    expect(within(rows[3]!).getByText(t.recruiterVacancy)).toBeTruthy();
    expect(
      screen.queryByText(messages.settings.priorities.autoRoutingOff),
    ).toBeNull();
  });

  it('shows the switch note and the empty group', async () => {
    answer({ autoRouting: false, items: [] });
    setup();
    expect(
      await screen.findByText(messages.settings.priorities.autoRoutingOff),
    ).toBeTruthy();
    expect(
      screen.getByText(messages.applications.routing.noVacancy),
    ).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('offers a retry after a failed load', async () => {
    vi.mocked(apiRequest).mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND'));
    setup();
    expect((await screen.findByRole('alert')).textContent).toContain(
      messages.states.errorTitle,
    );
    answer({ autoRouting: true, items: [row(12, {})] });
    await userEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    expect(await screen.findAllByRole('listitem')).toHaveLength(1);
  });
});
