import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { POLYGRAPH_STATUSES } from '@/lib/polygraph-options';
import {
  polygraphReadSchema,
  polygraphStepperSchema,
} from '@/lib/schemas/polygraph-read';
import type { RequestContext } from '@/server/context/request-context';
import type { AttemptReadRow } from '@/server/repositories/polygraph-read';
import {
  presentPolygraphAttempt,
  presentPolygraphStepper,
} from '@/server/services/polygraph-read';
import { clock, FUTURE, PAST } from './fixtures';

const ctx = { clock } as RequestContext;
const row = (overrides: Partial<AttemptReadRow> = {}): AttemptReadRow => ({
  status: 'RESULT_RETURNED',
  restricted: false,
  scheduledAt: PAST.toISOString(),
  cancelledAt: null,
  hrName: 'HR',
  city: 'City',
  address: 'Address',
  directions: null,
  id: randomUUID(),
  attemptNo: 1,
  hrUserId: randomUUID(),
  noShowComment: 'PRIVATE-NO-SHOW',
  reviewComment: 'PRIVATE-REVIEW',
  reviewedAt: null,
  reviewedBy: null,
  revisions: [
    {
      id: randomUUID(),
      revisionNo: 1,
      outcome: 'FAIL',
      comment: 'PRIVATE-RESULT',
      fileId: randomUUID(),
      recordedBy: randomUUID(),
      recordedAt: PAST.toISOString(),
      returnedBy: randomUUID(),
      returnedAt: PAST.toISOString(),
      returnComment: 'PRIVATE-RETURN',
    },
  ],
  ...overrides,
});

describe('neutral stepper [HIST-02, D258]', () => {
  it.each(POLYGRAPH_STATUSES)('emits only state and time for %s', (status) => {
    const projected = presentPolygraphStepper(
      ctx,
      JSON.stringify({
        status,
        scheduledAt: PAST.toISOString(),
        canReadReturn: false,
      }),
    );
    expect(Object.keys(projected.polygraph!).sort()).toEqual([
      'scheduledAt',
      'state',
    ]);
    expect(polygraphStepperSchema.safeParse(projected.polygraph).success).toBe(
      true,
    );
  });
  it('maps correction for the row permission and schedule at the injected clock', () => {
    const text = (canReadReturn: boolean, status = 'RESULT_RETURNED') =>
      JSON.stringify({
        status,
        canReadReturn,
        scheduledAt: FUTURE.toISOString(),
      });
    expect(presentPolygraphStepper(ctx, text(false)).polygraph?.state).toBe(
      'AWAITING_RESULT',
    );
    expect(presentPolygraphStepper(ctx, text(true)).polygraph?.state).toBe(
      'RETURNED',
    );
    expect(
      presentPolygraphStepper(ctx, text(false, 'SCHEDULED')).polygraph?.state,
    ).toBe('SCHEDULED');
    expect(presentPolygraphStepper(ctx, null)).toEqual({});
  });
});

describe('attempt visibility [POLY-05, D254, D258]', () => {
  it.each(POLYGRAPH_STATUSES)('whitelists ordinary fields in %s', (status) => {
    const ordinary = presentPolygraphAttempt(
      ctx,
      row({ status, result: 'FAILED' }),
    );
    expect(Object.keys(ordinary).sort()).toEqual(
      [
        'state',
        'scheduledAt',
        'hrName',
        'city',
        'address',
        'directions',
        ...(['PASSED', 'FAILED', 'NOT_CONFIRMED'].includes(status)
          ? ['result']
          : []),
      ].sort(),
    );
    expect(JSON.stringify(ordinary)).not.toContain('PRIVATE');
  });
  it('preserves protected revisions only for the authorized row', () => {
    const protectedRow = row({ restricted: true });
    const projected = presentPolygraphAttempt(ctx, protectedRow);
    expect(projected).toMatchObject({
      state: 'RETURNED',
      status: 'RESULT_RETURNED',
      revisions: protectedRow.revisions,
    });
    expect(projected).not.toHaveProperty('restricted');
    expect(projected).not.toHaveProperty('cancelledAt');
    expect(
      polygraphReadSchema.safeParse({
        latest: projected,
        attempts: [projected],
        actions: ['RESULT'],
      }).success,
    ).toBe(true);
  });
  it('refuses extra fields in the public contract', () => {
    expect(
      polygraphStepperSchema.safeParse({
        state: 'DECIDED',
        scheduledAt: null,
        outcome: 'FAIL',
      }).success,
    ).toBe(false);
    expect(
      polygraphReadSchema.safeParse({
        latest: null,
        actions: [],
        retakeComment: 'hidden',
      }).success,
    ).toBe(false);
  });
});
