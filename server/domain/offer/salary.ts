import type { OfferTerms } from './model';

export interface SalaryRange {
  readonly minMinor: bigint | null;
  readonly maxMinor: bigint | null;
  readonly currency: string | null;
}

const MONTHS_IN_PERIOD: Record<OfferTerms['period'], bigint> = {
  MONTH: 1n,
  YEAR: 12n,
};

export function salaryOutsideRange(
  {
    amountMinor,
    currency,
    period,
  }: Pick<OfferTerms, 'amountMinor' | 'currency' | 'period'>,
  { minMinor, maxMinor, currency: rangeCurrency }: SalaryRange,
): boolean {
  if (currency !== rangeCurrency) return false;
  const months = MONTHS_IN_PERIOD[period];
  return (
    (minMinor !== null && amountMinor < minMinor * months) ||
    (maxMinor !== null && amountMinor > maxMinor * months)
  );
}
