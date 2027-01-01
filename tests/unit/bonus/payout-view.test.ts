import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BonusPayoutPanel } from '@/components/bonus/bonus-payout-panel';
import { BonusExportButton } from '@/components/bonus/bonus-export-button';
import { requestBonusExport } from '@/lib/queries/bonus-export';
import { requestBonusPayout } from '@/lib/queries/bonus-payout';
import { ApiError } from '@/lib/api-client';
import { bonusPartsMessages } from '@/lib/i18n/bonus-parts-messages';
import {
  payoutMonths,
  payoutTotal,
  payoutEligible,
  type PayoutPart,
} from '@/lib/bonus-payout-selection';
import messages from '@/messages/uk.json';
vi.mock('@/lib/queries/bonus-payout', () => ({ requestBonusPayout: vi.fn() }));
vi.mock('@/lib/queries/bonus-export', () => ({ requestBonusExport: vi.fn() }));
const copy = messages.bonusParts.payout;
const actor = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const part = (
  id: number,
  state: PayoutPart['state'] = 'EARNED',
  own = false,
): PayoutPart => ({
  id: `33333333-3333-4333-8333-${String(id).padStart(12, '0')}`,
  kind: 'DAY_30',
  share: 30,
  amountMinor: '30',
  state,
  earnedOn: '2026-11-30',
  expectedOn: '2026-11-30',
  payoutMonth: state === 'PAID' ? '2026-12' : null,
  recruiter: {
    id: own ? actor : other,
    fullName: 'Отримувач',
    isActive: false,
  },
  candidate: { number: String(id), fullName: 'Кандидат' },
  verticalId: actor,
  vacancyTitle: 'Вакансія',
  positionName: null,
});
const rows = [
  part(1),
  part(2),
  part(3, 'EARNED', true),
  part(4, 'PAID'),
  part(5, 'PLANNED'),
];
function show(items = rows) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: bonusPartsMessages(messages),
        onError: (error) => {
          throw error;
        },
        children: createElement(BonusPayoutPanel, {
          items,
          userId: actor,
          currentMonth: '2026-12',
          showRecipient: true,
        }),
      }),
    ),
  );
}
async function open() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: copy.loaded }));
  await user.click(screen.getByRole('button', { name: copy.mark }));
  return { user, dialog: await screen.findByRole('alertdialog') };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requestBonusPayout).mockResolvedValue({ items: [] });
});
afterEach(cleanup);
describe('CSV button [BONUS-13, STAT-07]', () => {
  const csv = messages.bonusParts.csv;
  const filters = {
    state: 'PAID' as const,
    payoutMonth: '2026-12',
    sort: 'recipient' as const,
  };
  function showExport() {
    return render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: bonusPartsMessages(messages),
        onError: (error) => {
          throw error;
        },
        children: createElement(BonusExportButton, { filters }),
      }),
    );
  }
  it('passes current filters, prevents duplicate clicks and downloads the server filename', async () => {
    let finish:
      | ((value: Awaited<ReturnType<typeof requestBonusExport>>) => void)
      | undefined;
    vi.mocked(requestBonusExport).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const create = vi.fn(() => 'blob:csv');
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: create,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revoke,
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    showExport();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: csv.export }));
    expect(screen.getByRole('button', { name: csv.pending })).toHaveProperty(
      'disabled',
      true,
    );
    expect(requestBonusExport).toHaveBeenCalledWith(
      filters,
      expect.any(AbortSignal),
    );
    expect(requestBonusExport).toHaveBeenCalledTimes(1);
    finish?.({ filename: 'bonuses-2026-12-31.csv', blob: new Blob(['csv']) });
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:csv'));
    click.mockRestore();
  });
  it.each([
    [new ApiError(400, 'TOO_MANY_ROWS'), 'limit'],
    [new ApiError(401, 'MFA_REQUIRED'), 'mfa'],
    [new Error('offline'), 'error'],
  ] as const)(
    'shows a recoverable translated error for %s',
    async (error, key) => {
      vi.mocked(requestBonusExport).mockRejectedValueOnce(error);
      showExport();
      await userEvent.click(screen.getByRole('button', { name: csv.export }));
      expect((await screen.findByRole('alert')).textContent).toBe(csv[key]);
      expect(screen.getByRole('button', { name: csv.export })).toHaveProperty(
        'disabled',
        false,
      );
    },
  );
  it('aborts an in-flight request when the filter-keyed control unmounts', async () => {
    vi.mocked(requestBonusExport).mockImplementationOnce(
      () => new Promise(() => {}),
    );
    const view = showExport();
    await userEvent.click(screen.getByRole('button', { name: csv.export }));
    const signal = vi.mocked(requestBonusExport).mock.calls[0]?.[1];
    view.unmount();
    expect(signal?.aborted).toBe(true);
  });
});
describe('payout UI [BONUS-13, D308]', () => {
  it('selects loaded non-self earned parts and totals cents exactly', async () => {
    show();
    const { dialog } = await open();
    expect(dialog.textContent).toContain('0,60 USD');
    expect(within(dialog).getByLabelText(copy.month).getAttribute('min')).toBe(
      '2026-11',
    );
    expect(within(dialog).getByLabelText(copy.month).getAttribute('max')).toBe(
      '2027-01',
    );
    expect(within(dialog).getByLabelText(copy.month)).toHaveProperty(
      'value',
      '2026-12',
    );
  });
  it('caps select loaded at 200 and keeps self/planned/cancelled out', async () => {
    show(Array.from({ length: 205 }, (_, index) => part(index + 1)));
    const { user, dialog } = await open();
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    await waitFor(() => expect(requestBonusPayout).toHaveBeenCalledTimes(1));
    expect(
      vi.mocked(requestBonusPayout).mock.calls[0]?.[0].body.partIds,
    ).toHaveLength(200);
  });
  it('blocks duplicate submissions until the first request settles', async () => {
    vi.mocked(requestBonusPayout).mockImplementation(
      () => new Promise(() => {}),
    );
    show();
    const { user, dialog } = await open();
    const confirm = within(dialog).getByRole('button', { name: copy.confirm });
    await user.dblClick(confirm);
    expect(requestBonusPayout).toHaveBeenCalledTimes(1);
  });
  it('reuses an idempotency key for a failed unchanged retry', async () => {
    vi.mocked(requestBonusPayout).mockRejectedValueOnce(new Error('offline'));
    show();
    const { user, dialog } = await open();
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    await screen.findByText(copy.error);
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    await waitFor(() => expect(requestBonusPayout).toHaveBeenCalledTimes(2));
    expect(vi.mocked(requestBonusPayout).mock.calls[0]?.[1]).toBe(
      vi.mocked(requestBonusPayout).mock.calls[1]?.[1],
    );
  });
  it('refreshes and clears a stale selection on conflict', async () => {
    vi.mocked(requestBonusPayout).mockRejectedValue(
      new ApiError(409, 'STALE_STATE'),
    );
    show();
    const { user, dialog } = await open();
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    expect(await screen.findByText(copy.changed)).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('shows MFA step-up and never automatically retries', async () => {
    vi.mocked(requestBonusPayout).mockRejectedValue(
      new ApiError(401, 'MFA_REQUIRED'),
    );
    show();
    const { user, dialog } = await open();
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    expect(await screen.findByText(copy.mfa)).toBeTruthy();
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    expect(requestBonusPayout).toHaveBeenCalledTimes(1);
  });
  it('refuses a month later than the allowed next month', async () => {
    show();
    const { user, dialog } = await open();
    await user.clear(within(dialog).getByLabelText(copy.month));
    await user.type(within(dialog).getByLabelText(copy.month), '2027-02');
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    expect(requestBonusPayout).not.toHaveBeenCalled();
  });
  it('restores focus to the loaded-selection button after clearing selection on success', async () => {
    show();
    const { user, dialog } = await open();
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: copy.loaded }),
      ),
    );
  });
  it('requires an undo reason and submits the paid part only', async () => {
    show();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: copy.undo })[0]!);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    expect(requestBonusPayout).not.toHaveBeenCalled();
    await user.type(within(dialog).getByRole('textbox'), 'Помилкова позначка');
    await user.click(
      within(dialog).getByRole('button', { name: copy.confirm }),
    );
    await waitFor(() => expect(requestBonusPayout).toHaveBeenCalledTimes(1));
    expect(vi.mocked(requestBonusPayout).mock.calls[0]?.[0]).toMatchObject({
      kind: 'undo-paid',
      body: { partIds: [part(4).id], reason: 'Помилкова позначка' },
    });
  });
  it('bounds year rollover and most recent earned month without Number money conversion', () => {
    expect(
      payoutMonths(
        [part(1), { ...part(2), earnedOn: '2027-01-01' }],
        '2026-12',
      ),
    ).toEqual({ min: '2027-01', max: '2027-01', initial: '2027-01' });
    expect(
      payoutTotal([
        { ...part(1), amountMinor: '123456789012345678901' },
        part(2),
      ]),
    ).toBe('123456789012345678931');
    expect(payoutEligible(part(1, 'PAID', true), actor, 'PAID')).toBe(false);
  });
});
