import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, use } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ApplicationBonusBlock from '@/components/bonus/application-bonus-block';
import {
  ApplicationBonusSection,
  type ApplicationBonusProps,
} from '@/components/bonus/application-bonus-section';
import type * as ApiClientModule from '@/lib/api-client';
import type * as BonusBlockModule from '@/components/bonus/application-bonus-block';
import { apiRequest, ApiError } from '@/lib/api-client';
import { applicationBonusQuery } from '@/lib/queries/application-bonus';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { queryKeys } from '@/lib/query-keys';
import type { ApplicationBonus } from '@/lib/schemas/bonus-parts';
import { meSchema } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';
const control = vi.hoisted(() => ({ fail: false, suspend: false }));
vi.mock('@/lib/api-client', async (load) => ({
  ...(await load<typeof ApiClientModule>()),
  apiRequest: vi.fn(),
}));
vi.mock('@/components/bonus/application-bonus-block', async (load) => {
  const actual = await load<typeof BonusBlockModule>();
  const pending = new Promise<never>(() => {});
  return {
    default: function ControlledBonus(props: ApplicationBonusProps) {
      if (control.fail) throw new Error('chunk');
      if (control.suspend) return use(pending);
      return createElement(actual.default, props);
    },
  };
});
const candidate = '11111111-1111-4111-8111-111111111111';
const application = '22222222-2222-4222-8222-222222222222';
const second = '33333333-3333-4333-8333-333333333333';
const props: ApplicationBonusProps = {
  candidateId: candidate,
  application: { id: application, version: 1 },
  access: {
    state: { kind: 'readable' },
    enabled: () => true,
    capture: () => ({ isCurrent: () => true }),
  },
};
const bonus: ApplicationBonus = {
  terms: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
  parts: [
    {
      id: second,
      kind: 'DAY_30',
      share: 30,
      state: 'EARNED',
      amountMinor: '30000',
      expectedOn: '2026-12-01',
      earnedOn: '2026-12-02',
      payoutMonth: null,
      recruiter: { id: candidate, fullName: 'Отримувач', isActive: false },
    },
  ],
};
const me = (role = 'RECRUITER', granted = true) =>
  meSchema.parse({
    user: {
      id: candidate,
      email: 'a@demo',
      fullName: 'Я',
      timezone: 'Europe/Kyiv',
    },
    roles: [{ role, vertical: null }],
    mfaRequired: false,
    grants: granted
      ? [
          {
            permission: 'bonus.read',
            scope: 'OWN',
            stage: null,
            verticalIds: [candidate],
          },
        ]
      : [],
  });
function setup({
  data,
  role,
  granted,
  error,
  section = false,
}: {
  data?: ApplicationBonus;
  role?: string;
  granted?: boolean;
  error?: Error;
  section?: boolean;
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(queryKeys.me(), me(role, granted));
  const key = queryKeys.candidateBonus(candidate, application, 1);
  if (data) client.setQueryData(key, data);
  if (error)
    client
      .getQueryCache()
      .find({ queryKey: key })
      ?.setState({ error, status: 'error' });
  const current = error
    ? { ...props, access: { ...props.access, enabled: () => false } }
    : props;
  const tree = (value = current) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        onError: (issue) => {
          throw issue;
        },
        children: createElement(
          section ? ApplicationBonusSection : ApplicationBonusBlock,
          value,
        ),
      }),
    );
  const view = render(tree());
  return {
    client,
    ...view,
    update: (value: ApplicationBonusProps) => view.rerender(tree(value)),
  };
}
beforeEach(() => {
  control.fail = false;
  control.suspend = false;
  vi.mocked(apiRequest).mockImplementation(() => new Promise<never>(() => {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe('application bonus card [BONUS-14]', () => {
  it('renders fixed terms, part dates and inactive recipient with picked messages', () => {
    setup({ data: bonus });
    expect(
      screen.getByRole('region', { name: messages.candidates.bonus.title }),
    ).toBeTruthy();
    expect(screen.getByText('1 000 USD')).toBeTruthy();
    expect(screen.getByText('300 USD')).toBeTruthy();
    expect(screen.getByText('02.12.2026')).toBeTruthy();
    expect(screen.getByText(/Деактивовано/)).toBeTruthy();
  });
  it('preserves fractional dollar parts', () => {
    setup({
      data: {
        terms: { amountMinor: '100', scheme: 'SPLIT_30_70' },
        parts: bonus.parts.map((part) => ({ ...part, amountMinor: '30' })),
      },
    });
    expect(screen.getByText('0,30 USD')).toBeTruthy();
  });
  it('shows no heading or zero when the bonus is absent', () => {
    const { container } = setup({ data: { terms: null, parts: [] } });
    expect(container.innerHTML).toBe('');
  });
  it('shows only the earlier recipient part without fixed terms', () => {
    setup({ data: { terms: null, parts: bonus.parts } });
    expect(screen.getByText('300 USD')).toBeTruthy();
    expect(screen.queryByText('1 000 USD')).toBeNull();
    expect(screen.queryByText(messages.candidates.bonus.fixed)).toBeNull();
  });
  it('shows a Ukrainian pending state without data', () => {
    setup();
    expect(screen.getByRole('status').textContent).toBe(
      messages.candidates.bonus.loading,
    );
  });
  it.each([401, 403, 404])('hides stale money on denial %s', (status) => {
    const { container } = setup({
      data: bonus,
      error: new ApiError(status, 'DENIED'),
    });
    expect(container.innerHTML).toBe('');
  });
  it('retains rows and offers retry after network failure', () => {
    setup({ data: bonus, error: new Error('network') });
    expect(screen.getByRole('alert').textContent).toContain(
      messages.candidates.bonus.loadError,
    );
    expect(
      screen.getByRole('button', { name: messages.common.retry }),
    ).toBeTruthy();
    expect(screen.getByText('300 USD')).toBeTruthy();
  });
  it('never shows the old application or version after switching', () => {
    const view = setup({ data: bonus });
    view.update({ ...props, application: { id: second, version: 1 } });
    expect(screen.queryByText('1 000 USD')).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
    view.update({ ...props, application: { id: application, version: 2 } });
    expect(screen.queryByText('1 000 USD')).toBeNull();
  });
  it.each(['FINANCE', 'HR', 'HEAD_HR', 'TEAM_LEAD'])(
    'mounts no bonus query for %s',
    (role) => {
      const { container } = setup({
        role,
        granted: role === 'FINANCE',
        data: bonus,
        section: true,
      });
      expect(container.innerHTML).toBe('');
      expect(apiRequest).not.toHaveBeenCalled();
    },
  );
  it('hides cached data as soon as the live grant disappears', async () => {
    const { client } = setup({ data: bonus, section: true });
    await screen.findByText('1 000 USD');
    act(() => client.setQueryData(queryKeys.me(), me('RECRUITER', false)));
    await waitFor(() => expect(screen.queryByText('1 000 USD')).toBeNull());
  });
  it('reserves hydrated content geometry while the lazy chunk is pending', async () => {
    control.suspend = true;
    const { container } = setup({ data: bonus, section: true });
    await waitFor(() =>
      expect(
        container.querySelector('[aria-hidden="true"] .invisible'),
      ).not.toBeNull(),
    );
    expect(screen.queryByRole('region')).toBeNull();
    expect(container.textContent).toContain('300 USD');
  });
  it('retries a failed lazy block without dropping cached data', async () => {
    control.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ data: bonus, section: true });
    const retry = await screen.findByRole('button', {
      name: messages.common.retry,
    });
    control.fail = false;
    await userEvent.setup().click(retry);
    expect(await screen.findByText('1 000 USD')).toBeTruthy();
  });
  it('keeps a readable card open after a bonus-only 404', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const currentMe = me();
    currentMe.grants.push({
      permission: 'candidate.read',
      scope: 'OWN',
      stage: null,
      verticalIds: [candidate],
    });
    client.setQueryData(queryKeys.me(), currentMe);
    client.setQueryData(queryKeys.candidate(candidate), { id: candidate });
    const hook = renderHook(
      () =>
        useCandidateCardAccess({
          candidateId: candidate,
          grants: currentMe.grants,
          readKeys: [queryKeys.candidate(candidate)],
          clearLocal: () => {},
          refresh: () => {},
        }),
      {
        wrapper: ({ children }) =>
          createElement(QueryClientProvider, { client, children }),
      },
    );
    vi.mocked(apiRequest).mockRejectedValue(new ApiError(404, 'NOT_FOUND'));
    await act(async () => {
      await client.fetchQuery(applicationBonusQuery(candidate, application, 1));
    });
    expect(hook.result.current.state.kind).toBe('readable');
    expect(
      client.getQueryData(queryKeys.candidateBonus(candidate, application, 1)),
    ).toEqual({ terms: null, parts: [] });
    hook.unmount();
    client.clear();
  });
  it.each([401, 403, 429, 500])(
    'preserves the error for a non-404 response %s',
    async (status) => {
      const client = new QueryClient();
      const error = new ApiError(status, 'ERROR');
      vi.mocked(apiRequest).mockRejectedValue(error);
      await expect(
        client.fetchQuery({
          ...applicationBonusQuery(candidate, application, 1),
          retry: false,
        }),
      ).rejects.toBe(error);
      client.clear();
    },
  );
  it('deduplicates an invalidated old bonus key and the refreshed application version', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 30000, retry: false } },
    });
    const cardKey = queryKeys.candidate(candidate);
    client.setQueryData(cardKey, {
      applications: [{ id: application, version: 1 }],
    });
    let finishCard: (value: {
      applications: { id: string; version: number }[];
    }) => void = () => {};
    const nextCard = new Promise<{
      applications: { id: string; version: number }[];
    }>((resolve) => {
      finishCard = resolve;
    });
    const cardRead = client.fetchQuery({
      queryKey: cardKey,
      queryFn: () => nextCard,
      staleTime: 0,
    });
    vi.mocked(apiRequest).mockResolvedValue(bonus);
    const oldRead = client.fetchQuery(
      applicationBonusQuery(candidate, application, 1),
    );
    finishCard({ applications: [{ id: application, version: 2 }] });
    await cardRead;
    const newRead = client.fetchQuery(
      applicationBonusQuery(candidate, application, 2),
    );
    expect(await oldRead).toEqual(bonus);
    expect(await newRead).toEqual(bonus);
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(
      client.getQueryData(queryKeys.candidateBonus(candidate, application, 2)),
    ).toEqual(bonus);
    vi.mocked(apiRequest).mockResolvedValue({ terms: null, parts: [] });
    await client.invalidateQueries({ queryKey: cardKey });
    expect(
      await client.fetchQuery(applicationBonusQuery(candidate, application, 2)),
    ).toEqual({ terms: null, parts: [] });
    expect(apiRequest).toHaveBeenCalledTimes(2);
    client.clear();
  });
  it('uses the existing candidate invalidation family', () => {
    const client = new QueryClient();
    const key = queryKeys.candidateBonus(candidate, application, 1);
    client.setQueryData(key, bonus);
    refreshApplicationCaches(client, candidate);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    client.clear();
  });
});
