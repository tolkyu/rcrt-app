import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markBonusPaidSchema } from '@/lib/schemas/bonus-payout';
import { PAYOUT_LIMIT } from '@/lib/bonus-payout-selection';
import { apiRequest } from '@/lib/api-client';
import { requestBonusPayout } from '@/lib/queries/bonus-payout';
vi.mock('@/lib/api-client', () => ({ apiRequest: vi.fn() }));
const id = '11111111-1111-4111-8111-111111111111';
const key = '22222222-2222-4222-8222-222222222222';
beforeEach(() => {
  vi.clearAllMocks();
});
describe('payout request boundary [BONUS-13]', () => {
  it('sends the exact provided replay key and validated body', async () => {
    await requestBonusPayout(
      { kind: 'mark-paid', body: { partIds: [id], payoutMonth: '2026-12' } },
      key,
    );
    expect(apiRequest).toHaveBeenCalledWith(
      '/bonus/parts/mark-paid',
      expect.objectContaining({
        method: 'POST',
        body: { partIds: [id], payoutMonth: '2026-12' },
        headers: { 'Idempotency-Key': key },
      }),
    );
  });
  it('refuses an empty selection before sending', async () => {
    await expect(
      requestBonusPayout({ kind: 'mark-paid', body: { partIds: [] } }, key),
    ).rejects.toThrow();
    expect(apiRequest).not.toHaveBeenCalled();
  });
  it.each(['', 'x'.repeat(501)])(
    'refuses invalid undo reason before sending',
    async (reason) => {
      await expect(
        requestBonusPayout(
          { kind: 'undo-paid', body: { partIds: [id], reason } },
          key,
        ),
      ).rejects.toThrow();
      expect(apiRequest).not.toHaveBeenCalled();
    },
  );
  it('pins the UI selection cap to the H1 contract', () => {
    const ids = Array.from(
      { length: PAYOUT_LIMIT + 1 },
      (_, index) =>
        `33333333-3333-4333-8333-${String(index + 1).padStart(12, '0')}`,
    );
    expect(
      markBonusPaidSchema.safeParse({ partIds: ids.slice(0, PAYOUT_LIMIT) })
        .success,
    ).toBe(true);
    expect(markBonusPaidSchema.safeParse({ partIds: ids }).success).toBe(false);
  });
});
