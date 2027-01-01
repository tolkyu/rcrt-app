import type { PartRow, PayoutCommand, PayoutRefusal } from './types';
import { kyivDate } from '../../../lib/kyiv-date';
import type { Clock } from '../clock';
import { addCalendarMonths } from './months';

const REQUIRED_STATE = { markPaid: 'EARNED', undoPaid: 'PAID' } as const;

export function payoutRefusal(
  part: PartRow,
  command: PayoutCommand,
  actorId: string,
): PayoutRefusal | null {
  if (part.recipientId === actorId) return 'SELF_BENEFIT_FORBIDDEN';
  return part.state === REQUIRED_STATE[command] ? null : 'INVALID_TRANSITION';
}

export function payoutMonthAllowed(
  month: string,
  earnedOn: string,
  clock: Clock,
): boolean {
  return (
    month >= earnedOn.slice(0, 7) &&
    month <= addCalendarMonths(kyivDate(clock.now()), 1).slice(0, 7)
  );
}
