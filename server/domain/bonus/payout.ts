import type { PartRow, PayoutCommand, PayoutRefusal } from './types';

const REQUIRED_STATE = { markPaid: 'EARNED', undoPaid: 'PAID' } as const;

export function payoutRefusal(
  part: PartRow,
  command: PayoutCommand,
  actorId: string,
): PayoutRefusal | null {
  if (part.recipientId === actorId) return 'SELF_BENEFIT_FORBIDDEN';
  return part.state === REQUIRED_STATE[command] ? null : 'INVALID_TRANSITION';
}
