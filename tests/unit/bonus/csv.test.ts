import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestBonusExport } from '@/lib/queries/bonus-export';
import { bonusCsv } from '@/lib/bonus-csv';
import { AUDIT_ACTION_GROUPS } from '@/lib/audit-constants';
import messages from '@/messages/uk.json';

const row = {
  share: 30 as const,
  state: 'EARNED' as const,
  expectedOn: '2026-12-02',
  earnedOn: '2026-12-02',
  payoutMonth: '2026-12',
  positionName: 'Медіабаєр',
  vacancyTitle: 'Facebook',
  vacancyNumber: '7',
  candidateNumber: '12',
  candidateName: 'Олена',
  recruiter: { fullName: 'Рекрутер' },
  amountMinor: 30030n,
};
afterEach(() => vi.unstubAllGlobals());
describe('CSV download client', () => {
  it('sends only current filters with cookie credentials and no schema runtime', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response('csv', {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition':
            'attachment; filename="bonuses-2026-12-31.csv"',
        },
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    const signal = new AbortController().signal;
    const answer = await requestBonusExport(
      { state: 'PAID', payoutMonth: '2026-12', sort: 'date' },
      signal,
    );
    expect(answer.filename).toBe('bonuses-2026-12-31.csv');
    expect(fetcher).toHaveBeenCalledWith(
      '/api/v1/bonus/parts/export?state=PAID&payoutMonth=2026-12&sort=date',
      { credentials: 'same-origin', headers: { Accept: 'text/csv' }, signal },
    );
  });
  it.each([
    [
      new Response('{"code":"TOO_MANY_ROWS"}', { status: 400 }),
      'TOO_MANY_ROWS',
    ],
    [new Response('oops', { status: 503 }), 'INTERNAL'],
    [
      new Response('html', { headers: { 'Content-Type': 'text/html' } }),
      'INTERNAL',
    ],
  ])('rejects an unsuccessful or non-CSV answer', async (response, code) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    await expect(
      requestBonusExport({ sort: 'date' }, new AbortController().signal),
    ).rejects.toMatchObject({ code });
  });
});
describe('Excel CSV [BONUS-13, STAT-07, D308]', () => {
  it('writes the approved ten columns, BOM, CRLF, Ukrainian and exact cents', () => {
    const csv = bonusCsv([row]);
    expect(Buffer.from(csv).subarray(0, 3).toString('hex')).toBe('efbbbf');
    expect(csv.split('\r\n')).toEqual([
      '\uFEFF"Рекрутер";"Кандидат";"Номер кандидата";"Посада";"Вакансія";"Частина";"Сума, USD";"Дата нарахування";"Стан";"Місяць виплати"',
      '"Рекрутер";"Олена";"12";"Медіабаєр";"V-0007 · Facebook";"Частина 30%";"300,30";"02.12.2026";"Зароблено";"12.2026"',
      '',
    ]);
    expect(bonusCsv([{ ...row, amountMinor: '900719925474099301' }])).toContain(
      '"9007199254740993,01"',
    );
  });
  it.each([
    '=1+1',
    '+1',
    '-1',
    '@SUM(A1)',
    '  =1',
    '\ttext',
    '\rtext',
    '\ntext',
    '\u00a0@x',
  ])(
    'neutralizes formula or control prefix %j in every untrusted text column',
    (value) => {
      const csv = bonusCsv([
        {
          ...row,
          recruiter: { fullName: value },
          candidateName: value,
          positionName: value,
          vacancyTitle: value,
        },
      ]);
      expect(csv).toContain(`"'${value}";"'${value}"`);
      expect(csv).toContain(`;"'${value}";"V-0007 · ${value}";`);
    },
  );
  it('escapes quotes, semicolons and multiline cells', () => {
    expect(
      bonusCsv([{ ...row, candidateName: 'Олена; "Тест"\r\nДруга' }]),
    ).toContain('"Олена; ""Тест""\r\nДруга"');
  });
  it('keeps a header for empty results and substitutes hidden candidates', () => {
    expect(bonusCsv([]).split('\r\n')).toHaveLength(2);
    expect(
      bonusCsv([
        { ...row, candidateName: null, earnedOn: null, payoutMonth: null },
      ]),
    ).toContain('"Кандидат №12 (видалено)"');
    expect(bonusCsv([{ ...row, share: 100 }])).toContain('"Уся сума 100%"');
  });
  it('registers the Ukrainian audit action', () => {
    expect(AUDIT_ACTION_GROUPS.bonus).toContain('bonus.exported');
    expect(messages.settings.audit.actions.bonus.exported).toBe(
      'Експорт бонусів',
    );
  });
});
