import { createTranslator } from 'use-intl/core';
import messages from '../messages/uk.json';
import type { BonusPartList } from './schemas/bonus-parts';
import { formatBoardVacancyNumber } from './vacancy-number';

type CsvPart = Pick<
  BonusPartList['items'][number],
  | 'share'
  | 'state'
  | 'earnedOn'
  | 'payoutMonth'
  | 'positionName'
  | 'vacancyTitle'
> & {
  readonly amountMinor: string | bigint;
  readonly candidateNumber: string;
  readonly candidateName: string | null;
  readonly vacancyNumber: string;
  readonly recruiter: { readonly fullName: string };
};

const t = createTranslator({ locale: 'uk', messages, namespace: 'bonusParts' });
const states = {
  PLANNED: t('states.PLANNED'),
  EARNED: t('states.EARNED'),
  PAID: t('states.PAID'),
  CANCELLED: t('states.CANCELLED'),
};
const shares = {
  30: t('csv.part', { share: 30 }),
  70: t('csv.part', { share: 70 }),
  100: t('csv.fullAmount'),
};
const headers = [
  t('recipientId'),
  t('candidate'),
  t('csv.candidateNumber'),
  t('positionId'),
  t('csv.vacancy'),
  t('part'),
  t('amount'),
  t('csv.earnedOn'),
  t('state'),
  t('payoutMonth'),
];
const cell = (value: string) => {
  const safe = /^[\t\r\n]|^\s*[=+@-]/u.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
};
const date = (value: string | null) =>
  value
    ? `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}`
    : '';

export function bonusCsv(rows: readonly CsvPart[]): string {
  const lines = rows.map((row) => {
    const amount = BigInt(row.amountMinor);
    return [
      row.recruiter.fullName,
      row.candidateName ?? t('csv.deleted', { number: row.candidateNumber }),
      row.candidateNumber,
      row.positionName ?? '',
      `${formatBoardVacancyNumber(row.vacancyNumber)} · ${row.vacancyTitle}`,
      shares[row.share],
      `${amount / 100n},${(amount % 100n).toString().padStart(2, '0')}`,
      date(row.earnedOn),
      states[row.state],
      row.payoutMonth
        ? `${row.payoutMonth.slice(5, 7)}.${row.payoutMonth.slice(0, 4)}`
        : '',
    ];
  });
  return `\uFEFF${[headers, ...lines].map((line) => line.map(cell).join(';')).join('\r\n')}\r\n`;
}
