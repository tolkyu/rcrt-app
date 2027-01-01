import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBonusParts } from '@/server/services/bonus-parts';
import { listBonusExportRows } from '@/server/repositories/bonus-part-list';
import { writeAudit } from '@/server/audit';
import type { RequestContext } from '@/server/context/request-context';
import { roleContext } from '../authz/fixtures';

vi.mock('@/server/repositories/bonus-part-list', () => ({
  listBonusExportRows: vi.fn(),
}));
vi.mock('@/server/audit', () => ({ writeAudit: vi.fn() }));
const ctx = { auth: roleContext('FINANCE') } as RequestContext;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listBonusExportRows).mockResolvedValue([]);
});
describe('CSV export bounds and audit failure [BONUS-13, AUD-01]', () => {
  it('exports the full 10000-row boundary with exact cents', async () => {
    const row: Awaited<ReturnType<typeof listBonusExportRows>>[number] = {
      share: 30,
      state: 'EARNED',
      amountMinor: 30030n,
      earnedOn: '2026-12-02',
      payoutMonth: null,
      recruiter: { fullName: 'Рекрутер' },
      candidateNumber: '1',
      candidateName: 'Кандидат',
      vacancyNumber: '1',
      vacancyTitle: 'Вакансія',
      positionName: 'Посада',
    };
    vi.mocked(listBonusExportRows).mockResolvedValue(
      Array.from({ length: 10000 }, () => row),
    );
    const csv = await exportBonusParts(ctx, {});
    expect(csv.split('\r\n')).toHaveLength(10002);
    expect(csv.match(/"300,30"/g)).toHaveLength(10000);
    expect(writeAudit).toHaveBeenCalledWith(
      undefined,
      ctx,
      expect.objectContaining({
        details: expect.objectContaining({ rowCount: 10000 }),
      }),
    );
  });
  it('uses one bounded query, ignores page controls, and audits normalized filters only', async () => {
    await exportBonusParts(ctx, {
      payoutMonth: '2026-12',
      sort: 'recipient',
      ...{ cursor: 'arbitrary', limit: 1 },
    });
    expect(listBonusExportRows).toHaveBeenCalledOnce();
    expect(vi.mocked(listBonusExportRows).mock.calls[0]?.[1]).toMatchObject({
      limit: 10001,
      sort: 'recipient',
      states: null,
    });
    expect(writeAudit).toHaveBeenCalledWith(undefined, ctx, {
      action: 'bonus.exported',
      details: {
        rowCount: 0,
        payoutMonth: 202612,
        states: ['PLANNED', 'EARNED', 'PAID', 'CANCELLED'],
        sort: 'recipient',
      },
    });
  });
  it('rejects the sentinel row before serialization or audit', async () => {
    const rows: Awaited<ReturnType<typeof listBonusExportRows>> = [];
    rows.length = 10001;
    vi.mocked(listBonusExportRows).mockResolvedValue(rows);
    await expect(exportBonusParts(ctx, {})).rejects.toMatchObject({
      status: 400,
      code: 'TOO_MANY_ROWS',
    });
    expect(writeAudit).not.toHaveBeenCalled();
  });
  it('does not release a file when the audit write fails', async () => {
    vi.mocked(writeAudit).mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(exportBonusParts(ctx, {})).rejects.toThrow(
      'audit unavailable',
    );
  });
});
