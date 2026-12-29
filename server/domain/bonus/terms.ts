import type { BonusScheme, BonusShare, BonusTerms } from './types';

const FIRST_SHARE_PERCENT = 30n;

export function resolveVacancyBonus(
  position: { amountMinor: bigint | null; scheme: BonusScheme | null },
  vacancy: { override: boolean; amountMinor: bigint | null },
): BonusTerms | null {
  const amountMinor = vacancy.override
    ? vacancy.amountMinor
    : position.amountMinor;
  const { scheme } = position;
  return amountMinor === null || scheme === null
    ? null
    : { amountMinor, scheme };
}

export function splitBonus({
  amountMinor,
  scheme,
}: BonusTerms): readonly BonusShare[] {
  if (scheme === 'FULL') return [{ kind: 'PASS', amountMinor }];
  const first = (amountMinor * FIRST_SHARE_PERCENT) / 100n;
  return [
    { kind: 'DAY_30', amountMinor: first },
    { kind: 'PASS', amountMinor: amountMinor - first },
  ];
}
