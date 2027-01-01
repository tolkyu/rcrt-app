import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider, type AbstractIntlMessages } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { BonusPositionsView } from '@/components/bonus/bonus-positions-view';
import { VacancyBonusSection } from '@/components/bonus/vacancy-bonus-section';
import { ApiError } from '@/lib/api-client';
import type * as ApiClient from '@/lib/api-client';
import { appClientMessages } from '@/lib/app-client-messages';
import { bonusClientMessages } from '@/lib/i18n/bonus-messages';
import type { BonusViewer } from '@/lib/bonus-access';
import { refreshVacancy } from '@/lib/vacancy-refresh';
import type { BonusRequestMode } from '@/lib/queries/bonus';
import type {
  BonusChangeList,
  BonusPositionList,
  PendingBonusChange,
  VacancyBonus,
} from '@/lib/schemas/bonus';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<typeof ApiClient>()),
  apiRequest: api.request,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));

beforeAll(() =>
  Promise.all([
    import('@/components/bonus/bonus-position-dialog'),
    import('@/components/bonus/bonus-decision-dialog'),
    import('@/components/bonus/vacancy-bonus-block'),
    import('@/components/bonus/vacancy-bonus-dialog'),
  ]),
);

const t = messages.bonus;
const r = messages.bonus.request;
const VERTICAL = '11111111-1111-4111-8111-111111111111';
const ME = '22222222-2222-4222-8222-222222222222';
const POSITION = '00000000-0000-4000-8000-000000000001';
const VACANCY = '33333333-3333-4333-8333-333333333333';
type Request = BonusChangeList['items'][number];

const request = (overrides: Partial<Request> = {}): Request => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  target: { type: 'POSITION', id: POSITION },
  mode: 'SET',
  amountMinor: '200000',
  scheme: null,
  status: 'PENDING',
  reason: 'Ринок',
  requestedAt: '2026-11-16T08:00:00.000Z',
  decidedAt: null,
  declineReason: null,
  verticalId: VERTICAL,
  targetName: 'Медіабаєр',
  requestedByName: 'Олена',
  own: true,
  base: { override: false, amountMinor: null, scheme: null },
  ...overrides,
});

const pending: PendingBonusChange = {
  id: '00000000-0000-4000-8000-0000000000a1',
  mode: 'SET',
  amountMinor: '200000',
  reason: 'Ринок',
  requestedAt: '2026-11-16T08:00:00.000Z',
  requestedByName: 'Олена',
  own: true,
};

const position = (
  overrides: Partial<BonusPositionList['items'][number]> = {},
) => ({
  id: POSITION,
  verticalId: VERTICAL,
  name: 'Дизайнер',
  isActive: true,
  amountMinor: '100000',
  scheme: 'FULL' as const,
  pendingChange: null,
  ...overrides,
});

let queryClient: QueryClient;
let pages: BonusChangeList[];
let positions: BonusPositionList['items'];
let vacancyBonus: VacancyBonus;
let write: (path: string, body: unknown) => Promise<unknown>;

const writes = () =>
  api.request.mock.calls
    .filter(([, options]) => options.method === 'POST')
    .map(([path, options]) => ({ path, body: options.body }));

function answer(path: string, options: { method?: string; body?: unknown }) {
  if (options.method === 'POST') return write(path, options.body);
  if (path === '/bonus/positions') return Promise.resolve({ items: positions });
  if (path.endsWith('/bonus')) return Promise.resolve(vacancyBonus);
  const page = path.includes('cursor=') ? pages[1] : pages[0];
  return page
    ? Promise.resolve(page)
    : Promise.reject(new ApiError(503, 'INTERNAL_ERROR'));
}

function mount(
  children: ReactNode,
  pick: (source: typeof messages) => AbstractIntlMessages = appClientMessages,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient = client;
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: pick(messages),
      onError: (error) => {
        throw error;
      },
      children: createElement(QueryClientProvider, { client, children }),
    }),
  );
}

const showPage = (requestMode: BonusRequestMode, canEdit: boolean) =>
  mount(
    createElement(BonusPositionsView, {
      managedVerticals: [{ id: VERTICAL, name: 'Гемблінг' }],
      defaultVertical: 'all',
      initialLayout: 'table',
      canEdit,
      requestMode,
    }),
    bonusClientMessages,
  );

const head: BonusViewer = {
  userId: ME,
  grants: [
    {
      permission: 'bonus.amount.read',
      scope: 'VERTICAL',
      stage: null,
      verticalIds: [VERTICAL],
    } as BonusViewer['grants'][number],
  ],
};
const vacancy = {
  id: VACANCY,
  title: 'Медіабаєр',
  status: 'OPEN',
  vertical: { id: VERTICAL, name: 'Гемблінг' },
  position: { id: POSITION, name: 'Посада' },
  recruiters: [],
} as unknown as VacancyDetail;
const showVacancy = () =>
  mount(createElement(VacancyBonusSection, { vacancy, viewer: head }));
const editing = {
  override: false,
  amountMinor: null,
  positionScheme: 'FULL',
  correction: false,
  nextChangeIfSaved: '2027-02-28',
} as const;

const action = (verb: string, name: string) =>
  screen.findByRole('button', { name: `${verb}: ${name}` });
const confirm = (name: string) => screen.getByRole('button', { name });
const text = () => document.body.textContent!.replace(/\s/g, ' ');

beforeEach(() => {
  pages = [{ items: [request()], nextCursor: null }];
  positions = [];
  write = () => Promise.resolve({});
  api.request.mockReset();
  api.request.mockImplementation(answer);
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([
    new DOMRect(),
  ] as unknown as DOMRectList);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  window.history.replaceState(null, '', '/settings/bonuses');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Admin queue [BONUS-17, D302]', () => {
  it('asks for a scheme before the approval of a position without one', async () => {
    showPage('decide', true);
    await userEvent.click(await action(r.approve, 'Медіабаєр'));
    await screen.findByRole('alertdialog');
    await userEvent.click(confirm(r.approve));
    expect(writes()).toHaveLength(0);
    await userEvent.keyboard('{Escape}');
    await waitFor(async () =>
      expect(document.activeElement).toBe(await action(r.approve, 'Медіабаєр')),
    );
    await userEvent.click(await action(r.approve, 'Медіабаєр'));
    await screen.findByRole('alertdialog');
    await userEvent.click(screen.getByRole('radio', { name: t.scheme.FULL }));
    await userEvent.dblClick(confirm(r.approve));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(t.saved));
    expect(writes()).toEqual([
      {
        path: `/bonus/changes/${request().id}/approve`,
        body: { scheme: 'FULL' },
      },
    ]);
  });

  it('requires a comment to decline', async () => {
    showPage('decide', true);
    await userEvent.click(await action(r.decline, 'Медіабаєр'));
    await screen.findByRole('alertdialog');
    await userEvent.click(confirm(r.decline));
    expect(writes()).toHaveLength(0);
    await userEvent.type(
      screen.getByRole('textbox', { name: new RegExp(`^${r.commentLabel}`) }),
      'Ні',
    );
    await userEvent.click(confirm(r.decline));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: `/bonus/changes/${request().id}/decline`,
          body: { reason: 'Ні' },
        },
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('closes on a lost race, reports it and reloads the queue', async () => {
    write = () => {
      pages = [{ items: [], nextCursor: null }];
      return Promise.reject(new ApiError(409, 'BONUS_REQUEST_DECIDED'));
    };
    pages = [
      {
        items: [
          request({
            base: { override: false, amountMinor: '100000', scheme: 'FULL' },
          }),
        ],
        nextCursor: null,
      },
    ];
    showPage('decide', true);
    await userEvent.click(await action(r.approve, 'Медіабаєр'));
    await screen.findByRole('alertdialog');
    await userEvent.click(confirm(r.approve));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(r.errors.decided),
    );
    await waitFor(() => expect(screen.queryByText(r.title)).toBeNull());
    expect(writes()[0]!.body).toEqual({});
  });

  it('keeps the dialog open on stale data', async () => {
    write = () => Promise.reject(new ApiError(409, 'BONUS_REQUEST_STALE'));
    pages = [
      {
        items: [
          request({
            base: { override: false, amountMinor: '100000', scheme: 'FULL' },
          }),
        ],
        nextCursor: null,
      },
    ];
    showPage('decide', true);
    await userEvent.click(await action(r.approve, 'Медіабаєр'));
    await screen.findByRole('alertdialog');
    await userEvent.click(confirm(r.approve));
    expect((await screen.findByRole('alert')).textContent).toBe(t.stale);
  });

  it('loads the next page by the cursor', async () => {
    pages = [
      { items: [request()], nextCursor: 'next' },
      {
        items: [request({ id: POSITION, targetName: 'Друга' })],
        nextCursor: null,
      },
    ];
    showPage('decide', true);
    await userEvent.click(
      await screen.findByRole('button', {
        name: messages.dashboard.tasks.showMore,
      }),
    );
    expect(await screen.findByText('Друга')).toBeTruthy();
  });

  it('shows the load error of the queue', async () => {
    pages = [];
    showPage('decide', true);
    expect(await screen.findByText(t.loadError)).toBeTruthy();
  });
});

describe('Head Recruiter on «Бонуси» [BONUS-17, D302]', () => {
  it('shows the results and lets only an own open request be withdrawn', async () => {
    pages = [
      {
        items: [
          request(),
          request({
            id: POSITION,
            targetName: 'Чужа',
            own: false,
          }),
          request({
            id: VACANCY,
            targetName: 'Відмовлена',
            status: 'DECLINED',
            declineReason: 'Бюджет',
          }),
        ],
        nextCursor: null,
      },
    ];
    showPage('request', false);
    expect(await screen.findByText(r.status.DECLINED)).toBeTruthy();
    expect(text()).toContain(`${r.commentLabel}: Бюджет`);
    expect(screen.queryByRole('button', { name: new RegExp(r.approve) })).toBe(
      null,
    );
    expect(
      screen.getAllByRole('button', { name: new RegExp(`^${r.withdraw}`) }),
    ).toHaveLength(1);
    await userEvent.click(await action(r.withdraw, 'Медіабаєр'));
    await screen.findByRole('alertdialog');
    await userEvent.click(confirm(r.withdraw));
    await waitFor(() =>
      expect(writes()).toEqual([
        { path: `/bonus/changes/${request().id}/withdraw`, body: {} },
      ]),
    );
  });

  it('shows five rows of a long history with the open requests first', async () => {
    const history = Array.from({ length: 7 }, (_, index) =>
      request({
        id: `00000000-0000-4000-8000-0000000001${index}0`,
        targetName: `Історія ${index}`,
        status: 'APPROVED',
      }),
    );
    pages = [
      {
        items: [...history, request({ targetName: 'Відкритий' })],
        nextCursor: 'next',
      },
      {
        items: [
          request({ id: VACANCY, targetName: 'Стара', status: 'DECLINED' }),
        ],
        nextCursor: null,
      },
    ];
    showPage('request', false);
    await screen.findByText('Відкритий');
    const rows = () => screen.getAllByRole('listitem');
    expect(rows()).toHaveLength(5);
    expect(rows()[0]!.textContent).toContain('Відкритий');
    const more = () =>
      screen.getByRole('button', { name: messages.dashboard.tasks.showMore });
    await userEvent.click(more());
    expect(rows()).toHaveLength(8);
    await waitFor(() => expect(document.activeElement).toBe(rows()[5]));
    expect(
      api.request.mock.calls.filter(([path]) => path.includes('cursor=')),
    ).toHaveLength(0);
    await userEvent.click(more());
    expect(await screen.findByText('Стара')).toBeTruthy();
    expect(rows()).toHaveLength(9);
  });

  it('proposes an amount without a scheme and keeps the current one', async () => {
    pages = [{ items: [], nextCursor: null }];
    positions = [position()];
    write = () =>
      Promise.resolve({
        id: request().id,
        target: { type: 'POSITION', id: POSITION },
        status: 'PENDING',
        amountMinor: '200000',
      });
    showPage('request', false);
    await userEvent.click(await action(r.propose, 'Дизайнер'));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('radio')).toBeNull();
    const amount = screen.getByRole('textbox', {
      name: new RegExp(`^${t.amountLabel}`),
    });
    await userEvent.clear(amount);
    await userEvent.type(amount, '2000');
    await userEvent.type(
      screen.getByRole('textbox', { name: new RegExp(`^${t.reasonLabel}`) }),
      'Ринок',
    );
    await userEvent.click(confirm(r.propose));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(r.sent));
    expect(writes()[0]!.body).toEqual({
      target: { type: 'POSITION', id: POSITION },
      mode: 'SET',
      amountMinor: '200000',
      reason: 'Ринок',
      expected: { override: false, amountMinor: '100000', scheme: 'FULL' },
    });
    expect(text()).toContain('1 000 USD');
  });

  it('shows the open request on the row instead of a second proposal', async () => {
    pages = [{ items: [], nextCursor: null }];
    positions = [position({ pendingChange: pending })];
    showPage('request', false);
    expect(await screen.findByText(r.status.PENDING)).toBeTruthy();
    expect(text()).toContain('2 000 USD');
    expect(screen.queryByRole('button', { name: new RegExp(r.propose) })).toBe(
      null,
    );
    expect(await action(r.withdraw, 'Дизайнер')).toBeTruthy();
  });
});

describe('Head Recruiter on a vacancy [BONUS-17, D302]', () => {
  it('files a request and reports the open one of another screen', async () => {
    vacancyBonus = {
      terms: null,
      source: 'NONE',
      pendingChange: null,
      nextChangeFrom: null,
      editing,
    };
    write = () => Promise.reject(new ApiError(409, 'BONUS_REQUEST_PENDING'));
    showVacancy();
    await userEvent.click(await action(r.propose, t.vacancy.title));
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByRole('radio', { name: t.none }));
    await userEvent.type(
      screen.getByRole('textbox', { name: new RegExp(`^${t.reasonLabel}`) }),
      'Ринок',
    );
    await userEvent.click(confirm(r.propose));
    expect(await screen.findByText(r.errors.pending)).toBeTruthy();
    expect(writes()[0]!.body).toMatchObject({ mode: 'REMOVE' });
  });

  it('shows the open request with its reason and withdraws it', async () => {
    vacancyBonus = {
      terms: { amountMinor: '100000', scheme: 'FULL' },
      source: 'POSITION',
      pendingChange: { ...pending, mode: 'INHERIT', amountMinor: null },
      nextChangeFrom: null,
      editing,
    };
    showVacancy();
    expect(await screen.findByText(r.status.PENDING)).toBeTruthy();
    expect(screen.getByText('Ринок')).toBeTruthy();
    expect(screen.queryByRole('button', { name: new RegExp(r.propose) })).toBe(
      null,
    );
    await userEvent.click(await action(r.withdraw, t.vacancy.title));
    await screen.findByRole('alertdialog');
    await userEvent.click(confirm(r.withdraw));
    await waitFor(() =>
      expect(writes()).toEqual([
        { path: `/bonus/changes/${pending.id}/withdraw`, body: {} },
      ]),
    );
  });

  it('drops the open request after the actor cancels the vacancy', async () => {
    vacancyBonus = {
      terms: null,
      source: 'NONE',
      pendingChange: pending,
      nextChangeFrom: null,
      editing,
    };
    showVacancy();
    await action(r.withdraw, t.vacancy.title);
    vacancyBonus = { ...vacancyBonus, pendingChange: null };
    await refreshVacancy(queryClient, VACANCY);
    await waitFor(() =>
      expect(screen.queryByText(r.status.PENDING)).toBeNull(),
    );
  });
});
