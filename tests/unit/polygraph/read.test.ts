import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { POLYGRAPH_STATUSES } from '@/lib/polygraph-options';
import {
  polygraphReadSchema,
  polygraphPlanningReadSchema,
  polygraphReadQuerySchema,
  polygraphStepperSchema,
} from '@/lib/schemas/polygraph-read';
import type { RequestContext } from '@/server/context/request-context';
import { buildAuthContext } from '@/server/authz/context';
import type { BuiltinRole, UserId } from '@/server/authz/types';
import type { AttemptReadRow } from '@/server/repositories/polygraph-read';
import {
  presentPolygraphAttempt,
  presentPolygraphStepper,
  presentPolygraphPlanning,
} from '@/server/services/polygraph-read';
import { clock, FUTURE, PAST } from './fixtures';

const ctx = { clock } as RequestContext;
const row = (overrides: Partial<AttemptReadRow> = {}): AttemptReadRow => ({
  status: 'RESULT_RETURNED',
  restricted: false,
  scheduledAt: PAST.toISOString(),
  cancelledAt: null,
  locationId: randomUUID(),
  rescheduledAt: null,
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
      recordedByName: 'HR',
      recordedByActive: true,
      recordedAt: PAST.toISOString(),
      returnedBy: randomUUID(),
      returnedAt: PAST.toISOString(),
      returnComment: 'PRIVATE-RETURN',
    },
  ],
  ...overrides,
});

describe('planning projection [POLY-02, D244, D248]', () => {
  const userId = randomUUID() as UserId;
  const verticalId = randomUUID();
  const app = {
    id: randomUUID(),
    verticalId,
    owner: { id: userId, fullName: 'Owner', isActive: true },
    sourcerId: randomUUID(),
    teamLeadId: randomUUID(),
    stage: 'POLYGRAPH' as const,
    maxStageReached: 5,
    vacancyDeleted: false,
    vacancyStatus: 'OPEN' as const,
  };
  const context = (role: BuiltinRole, foreign = false) =>
    ({
      clock,
      auth: buildAuthContext({
        userId,
        aal: 'aal2',
        timezone: 'Europe/Kyiv',
        roles: [
          {
            role,
            verticalId:
              role === 'ADMIN' || role === 'FINANCE'
                ? null
                : foreign
                  ? randomUUID()
                  : verticalId,
          },
        ],
      }),
    }) as RequestContext;
  const scheduled = row({
    status: 'SCHEDULED',
    scheduledAt: FUTURE.toISOString(),
  });
  it.each(['ADMIN', 'HEAD_HR', 'HR', 'HEAD_RECRUITER', 'RECRUITER'] as const)(
    'allows the ready message for %s',
    (role) => {
      const projection = presentPolygraphPlanning(
        context(role),
        app,
        scheduled,
        [],
      );
      expect(projection.message?.kind).toBe('INVITATION');
      expect(projection.cancellation).toEqual({
        scheduledAt: scheduled.scheduledAt,
      });
      expect(
        polygraphPlanningReadSchema.safeParse({
          latest: null,
          actions: [],
          ...projection,
        }).success,
      ).toBe(true);
    },
  );
  it('keeps the cancellation time on a cancelled vacancy without an invitation', () => {
    const projection = presentPolygraphPlanning(
      context('HR'),
      { ...app, vacancyStatus: 'CANCELLED' },
      scheduled,
      [],
    );
    expect(projection).not.toHaveProperty('message');
    expect(projection.cancellation).toEqual({
      scheduledAt: scheduled.scheduledAt,
    });
  });
  it('omits the cancellation time without permission or a future session', () => {
    for (const [reader, subject, attempt] of [
      [context('TEAM_LEAD'), app, scheduled],
      [context('HR', true), app, scheduled],
      [context('HR'), { ...app, stage: 'OFFER' as const }, scheduled],
      [context('HR'), { ...app, vacancyDeleted: true }, scheduled],
      [context('HR'), app, { ...scheduled, status: 'ASSIGNED' as const }],
      [context('HR'), app, { ...scheduled, scheduledAt: PAST.toISOString() }],
      [context('HR'), app, { ...scheduled, scheduledAt: null }],
    ] as const)
      expect(
        presentPolygraphPlanning(reader, subject, attempt, []),
      ).not.toHaveProperty('cancellation');
  });
  it('omits a message for the sourcer, Team Lead and foreign role', () => {
    expect(
      presentPolygraphPlanning(
        context('RECRUITER'),
        {
          ...app,
          owner: { ...app.owner, id: randomUUID() },
          sourcerId: userId,
        },
        scheduled,
        [],
      ),
    ).not.toHaveProperty('message');
    expect(
      presentPolygraphPlanning(context('TEAM_LEAD'), app, scheduled, []),
    ).not.toHaveProperty('message');
    expect(
      presentPolygraphPlanning(context('HR', true), app, scheduled, []),
    ).not.toHaveProperty('message');
  });
  it('uses a rescheduled marker without exposing internal timestamps', () => {
    const projection = presentPolygraphPlanning(
      context('HR'),
      app,
      { ...scheduled, rescheduledAt: PAST.toISOString() },
      ['SCHEDULE'],
    );
    expect(projection.schedule?.locationId).toBe(scheduled.locationId);
    expect(projection.message?.kind).toBe('RESCHEDULED');
    expect(projection).not.toHaveProperty('rescheduledAt');
  });
  it('requires a future scheduled attempt and a current non-cancelled application', () => {
    for (const status of POLYGRAPH_STATUSES.filter(
      (status) => status !== 'SCHEDULED',
    ))
      expect(
        presentPolygraphPlanning(
          context('HR'),
          app,
          { ...scheduled, status },
          [],
        ),
      ).not.toHaveProperty('message');
    for (const scheduledAt of [
      clock.now().toISOString(),
      PAST.toISOString(),
      null,
    ])
      expect(
        presentPolygraphPlanning(
          context('HR'),
          app,
          { ...scheduled, scheduledAt },
          [],
        ),
      ).not.toHaveProperty('message');
    for (const changed of [
      { ...app, vacancyStatus: 'CANCELLED' as const },
      { ...app, stage: 'OFFER' as const },
      { ...app, vacancyDeleted: true },
    ])
      expect(
        presentPolygraphPlanning(context('HR'), changed, scheduled, []),
      ).not.toHaveProperty('message');
  });
  it('accepts only the explicit opt-in values', () => {
    for (const includePlanning of ['true', 'false'])
      expect(
        polygraphReadQuerySchema.safeParse({ includePlanning }).success,
      ).toBe(true);
    expect(polygraphReadQuerySchema.parse({})).toEqual({});
    expect(
      polygraphReadQuerySchema.safeParse({ includePlanning: '1' }).success,
    ).toBe(false);
  });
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
