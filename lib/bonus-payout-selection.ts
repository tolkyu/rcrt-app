import type { BonusPartList } from './schemas/bonus-parts';
import { addCalendarMonths } from '@/server/domain/bonus/months';
export type PayoutPart = BonusPartList['items'][number];
export const PAYOUT_LIMIT = 200;
export const payoutEligible = (
  part: PayoutPart,
  userId: string,
  state: 'EARNED' | 'PAID',
) => part.state === state && part.recruiter.id !== userId;
export const payoutTotal = (parts: readonly PayoutPart[]) =>
  parts.reduce((sum, part) => sum + BigInt(part.amountMinor), 0n).toString();
export function payoutMonths(parts: readonly PayoutPart[], current: string) {
  const min = parts.reduce(
    (latest, part) =>
      part.earnedOn && part.earnedOn.slice(0, 7) > latest
        ? part.earnedOn.slice(0, 7)
        : latest,
    '0001-01',
  );
  return {
    min,
    max: addCalendarMonths(`${current}-01`, 1).slice(0, 7),
    initial: current < min ? min : current,
  };
}
