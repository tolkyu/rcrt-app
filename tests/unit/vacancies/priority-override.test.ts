// @vitest-environment jsdom
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PriorityOverrideSection from '@/components/vacancies/priority-override-section';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { toast } from '@/lib/toast';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import messages from '@/messages/uk.json';
import { createTranslator } from 'next-intl';

vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/vacancies/v',
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const t = messages.vacancies.priorityOverride;
type Facts = NonNullable<VacancyDetail['teamLeadPriority']>;

const vacancyWith = (facts: Partial<Facts>) =>
  ({
    id: '11111111-1111-4111-8111-111111111111',
    number: 'V-0001',
    title: 'Медіабаєр',
    vertical: { id: '22222222-2222-4222-8222-222222222222', name: 'Гемблінг' },
    version: 3,
    teamLeadPriority: {
      override: null,
      leadPriority: 1,
      state: 'EDITABLE',
      ...facts,
    },
  }) as VacancyDetail;

function setup(facts: Partial<Facts> = {}) {
  const vacancy = vacancyWith(facts);
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(queryKeys.vacancy(vacancy.id), vacancy);
  function Card() {
    const { data } = useQuery<VacancyDetail>({
      queryKey: queryKeys.vacancy(vacancy.id),
      queryFn: () => Promise.resolve(vacancy),
    });
    return createElement(PriorityOverrideSection, {
      vacancy: data!,
      preview: false,
    });
  }
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(Card),
      }),
    }),
  );
  return client;
}

const open = async () => {
  await userEvent.click(screen.getByRole('button', { name: t.change }));
  return screen.findByLabelText(t.field);
};
const save = () =>
  userEvent.click(screen.getByRole('button', { name: t.save }));

describe('Team Lead priority override on the card [ROUTE-01]', () => {
  it('shows the Team Lead priority until the vacancy has its own', () => {
    setup();
    expect(screen.getByText('П1')).toBeTruthy();
    expect(screen.getByText(t.inherited)).toBeTruthy();
  });

  it('shows the empty state', () => {
    setup({ leadPriority: null });
    expect(screen.getByText(t.none)).toBeTruthy();
  });

  it.each([
    ['CLOSED', t.closed],
    ['NO_TEAM_LEAD', t.noTeamLead],
  ] as const)('gives the reason when %s', async (state, reason) => {
    setup({ state });
    expect(screen.getByText(reason)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: t.change }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers the step-up to an Admin without the second factor', () => {
    setup({ state: 'MFA' });
    expect(
      screen.getByRole('link', { name: messages.vacancies.stepUp.verify }),
    ).toBeTruthy();
  });

  it('rejects a value outside 0-99 in the field and sends nothing', async () => {
    setup();
    await userEvent.type(await open(), '100');
    await save();
    expect(screen.getByText(t.invalid)).toBeTruthy();
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('saves 0 optimistically with the version the card had', async () => {
    let finish!: (detail: VacancyDetail) => void;
    vi.mocked(apiRequest).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    setup();
    await userEvent.type(await open(), '0');
    await save();
    expect(await screen.findByText('П0')).toBeTruthy();
    expect(screen.getByText(t.overridden)).toBeTruthy();
    expect(apiRequest).toHaveBeenCalledWith(
      expect.stringContaining('/team-lead-priority'),
      expect.objectContaining({
        method: 'PUT',
        body: { priority: 0, expectedVersion: 3 },
      }),
    );
    finish({ ...vacancyWith({ override: 0 }), version: 4 });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('sends the version the Admin saw when the card changes under the open dialog', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new ApiError(409, 'STALE_STATE'));
    const client = setup();
    const input = await open();
    client.setQueryData(queryKeys.vacancy(vacancyWith({}).id), {
      ...vacancyWith({ override: 9 }),
      version: 8,
    });
    await userEvent.type(input, '7');
    await save();
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: { priority: 7, expectedVersion: 3 },
        }),
      ),
    );
  });

  it('clears the override with an empty field', async () => {
    vi.mocked(apiRequest).mockResolvedValue({
      ...vacancyWith({}),
      version: 4,
    });
    setup({ override: 5 });
    await userEvent.clear(await open());
    await save();
    expect(apiRequest).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        body: { priority: null, expectedVersion: 3 },
      }),
    );
  });

  it('puts the old value back and offers a retry when the network fails', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new TypeError('offline'));
    setup();
    await userEvent.type(await open(), '7');
    await save();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        t.toast.noConnection,
        expect.objectContaining({ action: expect.anything() }),
      ),
    );
    expect(screen.getByText('П1')).toBeTruthy();
    expect(screen.queryByText('П7')).toBeNull();
  });

  it('warns about a stale version', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new ApiError(409, 'STALE_STATE'));
    setup();
    await userEvent.type(await open(), '7');
    await save();
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        t.toast.stale,
        expect.anything(),
      ),
    );
  });

  it('writes the history line with the unset side named', () => {
    const translator = createTranslator({
      locale: 'uk',
      messages,
      namespace: 'vacancies',
    });
    const text = describeVacancyHistoryEvent(
      {
        id: '1',
        occurredAt: '2026-12-25T10:00:00.000Z',
        actor: null,
        type: 'vacancy.priority_override_changed',
        data: { from: null, to: 0 },
      },
      {
        t: translator,
        candidates: createTranslator({
          locale: 'uk',
          namespace: 'candidates',
          messages,
        }),
        stages: createTranslator({
          locale: 'uk',
          messages,
          namespace: 'candidates.stages',
        }),
        money: () => '',
      },
    );
    expect(text.sentence).toBe(
      'Змінено пріоритет тімліда для вакансії: загальний → П0',
    );
  });
});
