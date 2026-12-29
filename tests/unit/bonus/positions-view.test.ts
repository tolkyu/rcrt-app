import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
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
import { BonusLaunch } from '@/components/bonus/bonus-launch';
import { ApiError, apiRequest } from '@/lib/api-client';
import { bonusClientMessages } from '@/lib/i18n/bonus-messages';
import { bonusLaunchQuery, bonusPositionsQuery } from '@/lib/queries/bonus';
import type { BonusPositionList } from '@/lib/schemas/bonus';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('next/link', () => ({
  default: ({ href, ...props }: { href: string }) =>
    createElement('a', { href, ...props }),
}));
vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));

beforeAll(() => import('@/components/bonus/bonus-position-dialog'));

const t = messages.bonus;
const GAMBLING = '11111111-1111-4111-8111-111111111111';
const CRYPTO = '22222222-2222-4222-8222-222222222222';
const verticals = [
  { id: GAMBLING, name: 'Гемблінг' },
  { id: CRYPTO, name: 'Крипто' },
];
type Item = BonusPositionList['items'][number];

const item = (overrides: Partial<Item> & Pick<Item, 'id' | 'name'>): Item => ({
  verticalId: GAMBLING,
  isActive: true,
  amountMinor: null,
  scheme: null,
  ...overrides,
});
const BUYER = item({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Медіабаєр',
  amountMinor: '100000',
  scheme: 'SPLIT_30_70',
});
const DESIGNER = item({
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Дизайнер',
});

let view: ReturnType<typeof render>;
let desktop: boolean;
let stored: Item[];
const writes: { body: unknown; key: string }[] = [];
let write: (body: never) => Promise<unknown>;

const changed = (body: {
  target: { id: string };
  mode: 'SET' | 'REMOVE';
  amountMinor?: string;
  scheme?: Item['scheme'];
}) => ({
  id: '00000000-0000-4000-8000-0000000000ff',
  target: { type: 'POSITION', id: body.target.id },
  mode: body.mode,
  amountMinor: body.amountMinor ?? null,
  scheme: body.scheme ?? null,
  status: 'APPROVED',
  reason: 'x',
  requestedAt: '2026-11-16T08:00:00.000Z',
  decidedAt: '2026-11-16T08:00:00.000Z',
});

function mount(
  canEdit = true,
  managed = verticals,
  initialLayout: 'table' | 'cards' = 'table',
) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData<BonusPositionList>(bonusPositionsQuery().queryKey, {
    items: stored,
  });
  view = render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: bonusClientMessages(messages),
      onError: (error) => {
        throw error;
      },
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(BonusPositionsView, {
          managedVerticals: managed,
          defaultVertical: 'all',
          initialLayout,
          canEdit,
          requestMode: null,
        }),
      }),
    }),
  );
  return client;
}

beforeEach(() => {
  desktop = true;
  stored = [BUYER, DESIGNER];
  writes.length = 0;
  write = (body) => Promise.resolve(changed(body));
  window.history.replaceState(null, '', '/settings/bonuses');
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
    get matches() {
      return desktop;
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(apiRequest).mockImplementation(((
    path: string,
    options: { body?: unknown; headers?: Record<string, string> },
  ) => {
    if (path === '/bonus/positions') return Promise.resolve({ items: stored });
    if (path === '/bonus/launch')
      return Promise.resolve({
        launched: true,
        applicationCount: 0,
        positions: [],
      });
    writes.push({
      body: options.body,
      key: options.headers!['Idempotency-Key']!,
    });
    return write(options.body as never);
  }) as typeof apiRequest);
});

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const editName = (name: string) =>
  `${messages.settings.polygraphPlaces.edit}: ${name}`;
const open = async (name: string) => {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: editName(name) }));
  const dialog = await screen.findByRole('dialog');
  return { user, dialog };
};
const amountField = () =>
  screen.getByRole('textbox', { name: new RegExp(`^${t.amountLabel}`) });
const reasonField = () =>
  screen.getByRole('textbox', { name: new RegExp(`^${t.reasonLabel}`) });
const saveButton = () => screen.getByRole('button', { name: t.save });
const value = (amount: number, scheme: string) =>
  `${new Intl.NumberFormat('uk-UA').format(amount)} USD · ${scheme}`.replace(
    /\s/g,
    ' ',
  );
const rowOf = (name: string) =>
  screen.getByRole('rowheader', { name }).closest('tr')!;
const textOf = (name: string) => rowOf(name).textContent!.replace(/\s/g, ' ');

describe('single bonus launch [BONUS-21]', () => {
  const preview = {
    launched: false,
    applicationCount: 3,
    positions: [
      {
        positionId: BUYER.id,
        positionName: BUYER.name,
        applicationCount: 3,
        hasAmount: true,
      },
      {
        positionId: DESIGNER.id,
        positionName: DESIGNER.name,
        applicationCount: 1,
        hasAmount: false,
      },
    ],
  };

  function mountLaunch(initial: typeof preview | null = preview) {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    if (initial) client.setQueryData(bonusLaunchQuery().queryKey, initial);
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages: bonusClientMessages(messages),
        children: createElement(QueryClientProvider, {
          client,
          children: createElement(BonusLaunch),
        }),
      }),
    );
    return client;
  }

  async function confirmLaunch() {
    await userEvent.click(
      screen.getByRole('button', { name: t.launch.button }),
    );
    const dialog = await screen.findByRole('alertdialog');
    return within(dialog).getByRole('button', { name: t.launch.button });
  }

  it('disables the action while the preview loads and hides it after launch', async () => {
    let finish!: (result: typeof preview) => void;
    vi.mocked(apiRequest).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mountLaunch(null);
    expect(
      screen
        .getByRole('button', { name: t.launch.button })
        .hasAttribute('disabled'),
    ).toBe(true);
    finish({ ...preview, launched: true, positions: [] });
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: t.launch.button }),
      ).toBeNull(),
    );
  });

  it('shows a retryable preview failure and the MFA verification route', async () => {
    vi.mocked(apiRequest).mockRejectedValueOnce(
      new ApiError(429, 'RATE_LIMITED'),
    );
    vi.mocked(apiRequest).mockRejectedValueOnce(
      new ApiError(401, 'MFA_REQUIRED'),
    );
    mountLaunch(null);
    await screen.findByText(t.launch.loadError);
    await userEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    expect(
      (
        await screen.findByRole('link', {
          name: messages.settings.common.mfaVerify,
        })
      ).getAttribute('href'),
    ).toBe('/mfa/verify?next=%2Fsettings%2Fbonuses');
  });

  it('previews position counts, warns about missing amounts and prevents double submit', async () => {
    let finish!: (result: typeof preview) => void;
    vi.mocked(apiRequest).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const client = mountLaunch();
    const refresh = vi.spyOn(client, 'invalidateQueries');
    const confirm = await confirmLaunch();
    const list = screen.getByRole('list', { name: t.launch.positions });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list.textContent).toContain(DESIGNER.name);
    expect(list.textContent).toContain(t.launch.missingAmount);
    await userEvent.dblClick(confirm);
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    expect(apiRequest).toHaveBeenCalledWith(
      '/bonus/launch',
      expect.objectContaining({ method: 'POST', body: { confirm: true } }),
    );
    finish({ ...preview, launched: true, positions: [] });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(client.getQueryData(bonusLaunchQuery().queryKey)).toMatchObject({
      launched: true,
    });
    expect(screen.queryByRole('button', { name: t.launch.button })).toBeNull();
    expect(refresh).toHaveBeenCalledWith({ queryKey: ['bonus'] });
    expect(toast.success).toHaveBeenCalledWith(
      t.launch.saved.replace('{count}', '3'),
    );
  });

  it('blocks another launch until MFA is verified', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new ApiError(401, 'MFA_REQUIRED'));
    mountLaunch();
    const confirm = await confirmLaunch();
    await userEvent.click(confirm);
    await screen.findByRole('link', {
      name: messages.settings.common.mfaVerify,
    });
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(confirm);
    expect(apiRequest).toHaveBeenCalledTimes(1);
  });

  it('retires the action on a concurrent launch even if refreshing fails', async () => {
    vi.mocked(apiRequest).mockRejectedValue(
      new ApiError(409, 'BONUS_ALREADY_LAUNCHED'),
    );
    const client = mountLaunch();
    await userEvent.click(await confirmLaunch());
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(client.getQueryData(bonusLaunchQuery().queryKey)).toMatchObject({
      launched: true,
    });
    expect(screen.queryByRole('button', { name: t.launch.button })).toBeNull();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(t.launch.alreadyLaunched),
    );
  });

  it('allows a retry after a network error', async () => {
    vi.mocked(apiRequest).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(apiRequest).mockResolvedValueOnce({
      ...preview,
      launched: true,
      positions: [],
    });
    mountLaunch();
    const confirm = await confirmLaunch();
    await userEvent.click(confirm);
    await screen.findByText(messages.vacancies.draft.close.error.network);
    await userEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(
      vi
        .mocked(apiRequest)
        .mock.calls.filter(([, options]) => options.method === 'POST'),
    ).toHaveLength(2);
  });
});

describe('«Бонуси» list [BONUS-01, D302]', () => {
  it('shows amount and scheme or «Без бонусу», without actions for a reader', () => {
    mount(false, [verticals[0]!]);
    expect(textOf(BUYER.name)).toContain(value(1000, '30/70'));
    expect(textOf(DESIGNER.name)).toContain(t.none);
    expect(screen.queryByRole('button', { name: editName(BUYER.name) })).toBe(
      null,
    );
    expect(screen.queryByRole('tablist')).toBe(null);
  });

  it('finds a position by name', async () => {
    mount();
    const user = userEvent.setup();
    const search = screen.getByRole('searchbox');
    await user.type(search, 'дизай');
    expect(screen.queryByRole('rowheader', { name: BUYER.name })).toBe(null);
    expect(screen.getByRole('rowheader', { name: DESIGNER.name })).toBeTruthy();
    await user.type(search, 'zzz');
    expect(screen.getByText(messages.common.comboboxEmpty)).toBeTruthy();
  });

  it('shows the load error with a retry', async () => {
    vi.mocked(apiRequest).mockRejectedValue(
      new ApiError(503, 'INTERNAL_ERROR'),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages: bonusClientMessages(messages),
        children: createElement(QueryClientProvider, {
          client,
          children: createElement(BonusPositionsView, {
            managedVerticals: verticals,
            defaultVertical: 'all',
            initialLayout: 'table',
            canEdit: true,
            requestMode: null,
          }),
        }),
      }),
    );
    expect(await screen.findByText(t.loadError)).toBeTruthy();
    expect(
      within(
        screen.getByRole('region', { name: messages.positions.listLabel }),
      ).getByRole('button', { name: messages.common.retry }),
    ).toBeTruthy();
  });
});

describe('bonus dialog [BONUS-01, BONUS-18, D303]', () => {
  it('starts with nothing chosen, shows field errors and sends nothing', async () => {
    mount();
    const { user } = await open(DESIGNER.name);
    for (const radio of screen.getAllByRole('radio'))
      expect(radio.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('button', { name: t.remove })).toBe(null);
    await user.type(amountField(), '10.5');
    await user.click(saveButton());
    expect(screen.getByText(t.errors.amount)).toBeTruthy();
    expect(screen.getByText(t.errors.scheme)).toBeTruthy();
    expect(
      screen.getByText(messages.common.confirmReasonRequired),
    ).toBeTruthy();
    expect(document.activeElement).toBe(amountField());
    expect(writes).toEqual([]);
  });

  it('sets a bonus once per submit and updates the row', async () => {
    let resolve: () => void = () => undefined;
    write = (body) =>
      new Promise((done) => {
        resolve = () => {
          stored = [
            BUYER,
            { ...DESIGNER, amountMinor: '150000', scheme: 'FULL' },
          ];
          done(changed(body));
        };
      });
    mount();
    const { user } = await open(DESIGNER.name);
    await user.type(amountField(), '1500');
    await user.click(screen.getByRole('radio', { name: t.scheme.FULL }));
    await user.type(reasonField(), 'Нова ставка');
    await user.dblClick(saveButton());
    await user.type(amountField(), '{Enter}');
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toEqual({
      target: { type: 'POSITION', id: DESIGNER.id },
      mode: 'SET',
      amountMinor: '150000',
      scheme: 'FULL',
      reason: 'Нова ставка',
      expected: { override: false, amountMinor: null, scheme: null },
    });
    resolve();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBe(null));
    expect(toast.success).toHaveBeenCalledWith(t.saved);
    expect(textOf(DESIGNER.name)).toContain(value(1500, '100%'));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: editName(DESIGNER.name) }),
      ),
    );
  });

  it('keeps saving disabled while nothing changed and removes the bonus', async () => {
    mount();
    const { user } = await open(BUYER.name);
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText(messages.settings.polygraphPlaces.dialog.unchanged),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: t.remove }));
    expect(
      screen.getByText(messages.common.confirmReasonRequired),
    ).toBeTruthy();
    expect(writes).toEqual([]);
    await user.type(reasonField(), 'Скасовано');
    await user.click(screen.getByRole('button', { name: t.remove }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toMatchObject({
      mode: 'REMOVE',
      expected: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
    });
    expect(writes[0]!.body).not.toHaveProperty('amountMinor');
  });

  it('keeps the typed text on STALE_STATE, shows the new value and retries with a new key', async () => {
    write = () => {
      stored = [{ ...BUYER, amountMinor: '300000' }, DESIGNER];
      return Promise.reject(new ApiError(409, 'STALE_STATE'));
    };
    mount();
    const { user, dialog } = await open(BUYER.name);
    await user.clear(amountField());
    await user.type(amountField(), '2000');
    await user.type(reasonField(), 'Причина');
    await user.click(saveButton());
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      t.stale,
    );
    expect(within(dialog).getByText(value(3000, '30/70'))).toBeTruthy();
    expect((amountField() as HTMLInputElement).value).toBe('2000');
    expect((reasonField() as HTMLTextAreaElement).value).toBe('Причина');
    write = (body) => Promise.resolve(changed(body));
    await user.click(saveButton());
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.body).toMatchObject({
      expected: { amountMinor: '300000' },
    });
    expect(writes[1]!.key).not.toBe(writes[0]!.key);
  });

  it.each([
    [new ApiError(429, 'RATE_LIMITED'), messages.positions.errors.rateLimited],
    [new ApiError(503, 'INTERNAL_ERROR'), messages.settings.common.saveFailed],
    [new TypeError('fetch'), messages.vacancies.draft.close.error.network],
    [new ApiError(403, 'FORBIDDEN'), messages.positions.errors.forbidden],
    [
      new ApiError(409, 'NOTHING_CHANGED'),
      messages.settings.polygraphPlaces.dialog.unchanged,
    ],
    [new ApiError(401, 'MFA_REQUIRED'), messages.settings.mfaRequired],
  ])('shows %s and retries with the same key', async (error, text) => {
    write = () => Promise.reject(error);
    mount();
    const { user, dialog } = await open(BUYER.name);
    await user.clear(amountField());
    await user.type(amountField(), '2000');
    await user.type(reasonField(), 'Причина');
    await user.click(saveButton());
    expect(await within(dialog).findByText(text)).toBeTruthy();
    await user.click(saveButton());
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.key).toBe(writes[0]!.key);
  });

  it('maps server field errors to the fields', async () => {
    write = () =>
      Promise.reject(
        new ApiError(400, 'VALIDATION_FAILED', [
          { path: 'body.scheme', code: 'scheme_required' },
        ]),
      );
    mount();
    const { user } = await open(BUYER.name);
    await user.clear(amountField());
    await user.type(amountField(), '2000');
    await user.type(reasonField(), 'Причина');
    await user.click(saveButton());
    expect(await screen.findByText(t.errors.scheme)).toBeTruthy();
  });

  it('closes with a toast when the position is gone', async () => {
    write = () => Promise.reject(new ApiError(404, 'NOT_FOUND'));
    mount();
    const { user } = await open(BUYER.name);
    await user.click(screen.getByRole('radio', { name: t.scheme.FULL }));
    await user.type(reasonField(), 'Причина');
    await user.click(saveButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBe(null));
    expect(toast.error).toHaveBeenCalledWith(
      messages.positions.errors.notFound,
    );
  });

  const fillChange = async () => {
    const opened = await open(BUYER.name);
    await opened.user.clear(amountField());
    await opened.user.type(amountField(), '2000');
    await opened.user.type(reasonField(), 'Причина');
    return opened;
  };

  it('offline: shows the network banner, keeps the text, closes and reuses the key', async () => {
    write = () => Promise.reject(new TypeError('Failed to fetch'));
    mount();
    onlineManager.setOnline(false);
    const { user, dialog } = await fillChange();
    await user.click(saveButton());
    expect(
      await within(dialog).findByText(
        messages.vacancies.draft.close.error.network,
      ),
    ).toBeTruthy();
    expect((amountField() as HTMLInputElement).value).toBe('2000');
    expect((reasonField() as HTMLTextAreaElement).value).toBe('Причина');
    await user.click(saveButton());
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.key).toBe(writes[0]!.key);
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.settings.common.cancel,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBe(null));
  });

  it.each([
    ['save', t.save],
    ['remove', t.remove],
  ])('labels only the %s button as saving', async (_case, name) => {
    write = () => new Promise(() => undefined);
    mount();
    const { user, dialog } = await fillChange();
    await user.click(within(dialog).getByRole('button', { name }));
    const saving = await within(dialog).findAllByRole('button', {
      name: messages.settings.common.saving,
    });
    expect(saving).toHaveLength(1);
    expect(
      within(dialog).queryByRole('button', {
        name: name === t.save ? t.remove : t.save,
      }),
    ).toBeTruthy();
  });

  it('invalidates the bonus queries after a change', async () => {
    const client = mount();
    client.setQueryData(['bonus', 'other'], 1);
    const { user } = await fillChange();
    await user.click(saveButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBe(null));
    expect(client.getQueryState(['bonus', 'other'])?.isInvalidated).toBe(true);
  });

  it('updates the cache but stays silent when it succeeds after unmount', async () => {
    let resolve: () => void = () => undefined;
    write = (body) =>
      new Promise((done) => {
        resolve = () => done(changed(body));
      });
    const client = mount();
    const { user } = await fillChange();
    await user.click(saveButton());
    await waitFor(() => expect(writes).toHaveLength(1));
    view.unmount();
    resolve();
    await waitFor(() =>
      expect(
        client.getQueryData(bonusPositionsQuery().queryKey)?.items[0]
          ?.amountMinor,
      ).toBe('200000'),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows cards on a phone and opens the dialog from one', async () => {
    desktop = false;
    mount(true, verticals, 'cards');
    expect(screen.queryByRole('table')).toBe(null);
    const card = screen
      .getAllByRole('listitem')
      .find((entry) => entry.textContent!.includes(BUYER.name))!;
    expect(card.textContent!.replace(/\s/g, ' ')).toContain(
      value(1000, '30/70'),
    );
    const { dialog } = await open(BUYER.name);
    expect(dialog).toBeTruthy();
  });
});
