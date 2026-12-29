import { describe, expect, it } from 'vitest';
import { payoutRefusal } from '@/server/domain/bonus/payout';
import type {
  PartRow,
  PartState,
  PayoutCommand,
  PayoutRefusal,
} from '@/server/domain/bonus/types';

const part = (state: PartState, recipientId: string | null): PartRow => ({
  kind: 'PASS',
  state,
  amountMinor: 70_000n,
  expectedOn: '2026-12-02',
  earnedOn: null,
  recipientId,
  recipientIsAdmin: false,
  cancelledAt: null,
});

describe('payoutRefusal [BONUS-13, D308]', () => {
  it.each<[PayoutCommand, PartState, string | null, PayoutRefusal | null]>([
    ['markPaid', 'EARNED', 'recruiter', null],
    ['markPaid', 'PAID', 'recruiter', 'INVALID_TRANSITION'],
    ['markPaid', 'PLANNED', null, 'INVALID_TRANSITION'],
    ['markPaid', 'CANCELLED', 'recruiter', 'INVALID_TRANSITION'],
    ['markPaid', 'EARNED', 'actor', 'SELF_BENEFIT_FORBIDDEN'],
    ['undoPaid', 'PAID', 'recruiter', null],
    ['undoPaid', 'EARNED', 'recruiter', 'INVALID_TRANSITION'],
    ['undoPaid', 'PAID', 'actor', 'SELF_BENEFIT_FORBIDDEN'],
  ])('%s on %s of %s → %s', (command, state, recipient, refusal) => {
    expect(payoutRefusal(part(state, recipient), command, 'actor')).toBe(
      refusal,
    );
  });
});
