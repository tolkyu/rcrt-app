import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VacancyBonusSection } from '@/components/bonus/vacancy-bonus-section';
import { ApiError } from '@/lib/api-client';
import type * as ApiClient from '@/lib/api-client';
import { appClientMessages } from '@/lib/app-client-messages';
import { mayReadVacancyBonus, type BonusViewer } from '@/lib/bonus-access';
import type { VacancyBonus } from '@/lib/schemas/bonus';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<typeof ApiClient>()),
  apiRequest: api.request,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));

const t = messages.bonus;
const VERTICAL = '11111111-1111-4111-8111-111111111111';
const ME = '22222222-2222-4222-8222-222222222222';
const vacancy = {
  id: '33333333-3333-4333-8333-333333333333',
  title: 'Медіабаєр',
  status: 'OPEN',
  vertical: { id: VERTICAL, name: 'Гемблінг' },
  position: { id: '44444444-4444-4444-8444-444444444444', name: 'Посада' },
  recruiters: [{ id: ME, fullName: 'Я', isActive: true }],
} as unknown as VacancyDetail;

const grant = (permission: string, scope: 'GLOBAL' | 'VERTICAL' | 'ASSIGNED') =>
  ({
    permission,
    scope,
    stage: null,
    verticalIds: scope === 'GLOBAL' ? null : [VERTICAL],
  }) as BonusViewer['grants'][number];

const admin: BonusViewer = {
  userId: ME,
  grants: [
    grant('bonus.amount.read', 'GLOBAL'),
    grant('vacancy.bonus.update', 'GLOBAL'),
  ],
};
const recruiter: BonusViewer = {
  userId: ME,
  grants: [grant('bonus.amount.read', 'ASSIGNED')],
};

const terms = { amountMinor: '100000', scheme: 'SPLIT_30_70' } as const;
const editing = {
  override: false,
  amountMinor: null,
  positionScheme: 'SPLIT_30_70',
  correction: false,
  nextChangeIfSaved: '2027-02-28',
} as const;
const forAdmin: VacancyBonus = {
  terms,
  source: 'POSITION',
  nextChangeFrom: null,
  editing,
};

let closeVacancy: () => void;

function show(viewer: BonusViewer, answer: VacancyBonus) {
  api.request.mockImplementation((path: string) =>
    path.endsWith('/bonus')
      ? Promise.resolve(answer)
      : Promise.resolve({ target: { type: 'VACANCY', id: vacancy.id } }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = (current: VacancyDetail) =>
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: appClientMessages(messages),
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(VacancyBonusSection, {
          vacancy: current,
          viewer,
        }),
      }),
    });
  const view = render(tree(vacancy));
  closeVacancy = () => view.rerender(tree({ ...vacancy, status: 'FILLED' }));
  return view;
}

const editButton = () =>
  screen.findByRole('button', {
    name: `${messages.settings.polygraphPlaces.edit}: ${t.vacancy.title}`,
  });
const posts = () =>
  api.request.mock.calls.filter(([path]) => path === '/bonus/changes');

beforeEach(() => {
  api.request.mockReset();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('who mounts the block [D302]', () => {
  const vertical = { id: VERTICAL };
  const assigned = [{ id: ME }];
  it.each<[string, BonusViewer, boolean]>([
    ['Admin', admin, true],
    ['assigned Recruiter', recruiter, true],
    [
      'Head Recruiter',
      { userId: ME, grants: [grant('bonus.amount.read', 'VERTICAL')] },
      true,
    ],
    ['someone without the grant', { userId: ME, grants: [] }, false],
  ])('%s', (_name, viewer, expected) => {
    expect(
      mayReadVacancyBonus(viewer, { vertical, recruiters: assigned }),
    ).toBe(expected);
  });

  it('refuses a Recruiter who is not assigned', () => {
    expect(mayReadVacancyBonus(recruiter, { vertical, recruiters: [] })).toBe(
      false,
    );
  });

  it('asks nothing without the grant', () => {
    show({ userId: ME, grants: [] }, forAdmin);
    expect(api.request).not.toHaveBeenCalled();
  });
});

describe('vacancy bonus block [BONUS-16]', () => {
  it('shows a Recruiter the amount and no action', async () => {
    show(recruiter, { terms, source: 'VACANCY' });
    expect(await screen.findByText('1 000 USD · 30/70')).toBeTruthy();
    expect(screen.getByText(t.vacancy.own)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows nothing to a Recruiter when there is no bonus', async () => {
    const view = show(recruiter, { terms: null, source: 'REMOVED' });
    await waitFor(() => expect(api.request).toHaveBeenCalled());
    await waitFor(() => expect(view.container.textContent).toBe(''));
  });

  it('blocks the action until the next change date', async () => {
    show(admin, { ...forAdmin, nextChangeFrom: '2027-02-28' });
    const button = await editButton();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(
      screen.getAllByText('Наступна зміна можлива з 28.02.2027.').length,
    ).toBeGreaterThan(0);
  });

  it('keeps the action during the correction window', async () => {
    show(admin, {
      ...forAdmin,
      nextChangeFrom: '2027-02-28',
      editing: { ...editing, correction: true },
    });
    expect((await editButton()).getAttribute('aria-disabled')).toBeNull();
  });
});

describe('vacancy bonus dialog [BONUS-16, D317]', () => {
  const open = async (answer: VacancyBonus = forAdmin) => {
    show(admin, answer);
    await userEvent.click(await editButton());
    await screen.findByRole('dialog');
  };
  const radio = (name: string) => screen.getByRole('radio', { name });
  const save = (name: string) => screen.getByRole('button', { name });
  const amount = () =>
    screen.getByRole('textbox', { name: new RegExp(`^${t.amountLabel}`) });
  const reason = () =>
    screen.getByRole('textbox', { name: new RegExp(`^${t.reasonLabel}`) });

  it('sends one request with the stored values as expected', async () => {
    await open();
    await userEvent.click(radio(t.vacancy.own));
    await userEvent.type(amount(), '1500');
    await userEvent.type(reason(), 'Терміново');
    await userEvent.dblClick(save(t.save));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(t.saved));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![1]).toMatchObject({
      body: {
        target: { type: 'VACANCY', id: vacancy.id },
        mode: 'SET',
        amountMinor: '150000',
        reason: 'Терміново',
        expected: { override: false, amountMinor: null, scheme: null },
      },
    });
  });

  it('refuses a wrong amount and an empty reason without a request', async () => {
    await open();
    await userEvent.click(radio(t.vacancy.own));
    await userEvent.click(save(t.save));
    expect(screen.getByText(t.errors.amount)).toBeTruthy();
    expect(
      screen.getByText(messages.common.confirmReasonRequired),
    ).toBeTruthy();
    expect(document.activeElement).toBe(amount());
    expect(posts()).toHaveLength(0);
  });

  it('offers only «Як у посади» while the position has no scheme', async () => {
    await open({
      terms: null,
      source: 'VACANCY',
      nextChangeFrom: null,
      editing: {
        ...editing,
        override: true,
        amountMinor: '150000',
        positionScheme: null,
      },
    });
    expect(screen.getByText(t.errors.schemeMissing)).toBeTruthy();
    expect(radio(t.none).hasAttribute('disabled')).toBe(true);
    expect(radio(t.vacancy.asPosition).hasAttribute('disabled')).toBe(false);
  });

  it('focuses the block heading once the edit button is gone', async () => {
    await open();
    await userEvent.click(radio(t.none));
    await userEvent.type(reason(), 'Причина');
    api.request.mockImplementation((path: string) =>
      path === '/bonus/changes'
        ? Promise.reject(new ApiError(409, 'VACANCY_NOT_OPEN'))
        : Promise.resolve(forAdmin),
    );
    await userEvent.click(save(t.remove));
    await screen.findByText('Вакансію закрито.');
    closeVacancy();
    await userEvent.click(save(messages.settings.common.cancel));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: t.vacancy.title }),
      ),
    );
  });

  it.each([
    [new ApiError(409, 'STALE_STATE'), t.stale],
    [
      new ApiError(409, 'BONUS_CHANGE_TOO_SOON', [], {
        nextChangeOn: '2027-03-15',
      }),
      'Наступна зміна можлива з 15.03.2027.',
    ],
    [new ApiError(409, 'VACANCY_NOT_OPEN'), 'Вакансію закрито.'],
    [new ApiError(403, 'FORBIDDEN'), messages.positions.errors.forbidden],
    [new ApiError(429, 'RATE_LIMITED'), messages.positions.errors.rateLimited],
    [new ApiError(500, 'INTERNAL'), messages.settings.common.saveFailed],
    [new TypeError('offline'), messages.vacancies.draft.close.error.network],
  ])('keeps the text and explains %s', async (failure, text) => {
    await open();
    await userEvent.click(radio(t.none));
    await userEvent.type(reason(), 'Причина');
    api.request.mockImplementation((path: string) =>
      path === '/bonus/changes'
        ? Promise.reject(failure)
        : Promise.resolve(forAdmin),
    );
    await userEvent.click(save(t.remove));
    expect(await screen.findByText(text)).toBeTruthy();
    expect((reason() as HTMLTextAreaElement).value).toBe('Причина');
  });
});
