import { isBonusAmount } from './bonus-options';

const grouped = new Intl.NumberFormat('uk-UA');

export const bonusDollars = (minor: string): bigint => BigInt(minor) / 100n;

export const formatBonusDollars = (minor: string): string =>
  grouped.format(bonusDollars(minor));

export function formatBonusMoney(minor: string): string {
  const cents = BigInt(minor) % 100n;
  const dollars = formatBonusDollars(minor);
  return cents === 0n
    ? dollars
    : `${dollars},${cents.toString().padStart(2, '0')}`;
}

export function parseBonusDollars(text: string): string | null {
  const digits = text.replace(/\s/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  const minor = (BigInt(digits) * 100n).toString();
  return isBonusAmount(minor) ? minor : null;
}
