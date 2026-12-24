import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APPLICATION_ACTIONS,
  BOARD_ACTIONS,
} from '../../lib/application-actions';
import {
  applicationIdParamsSchema,
  applicationSchema,
} from '../../lib/schemas/application';
import {
  changeScreeningSchema,
  interviewNoShowSchema,
  interviewUpdateSchema,
} from '../../lib/schemas/interview';
import { buildAuthContext } from '../../server/authz/context';
import type { RoleCode, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import {
  changeScreening,
  markInterviewNoShow,
  updateTlInterview,
} from '../../server/services/application-interview-change';
import { scheduleTlInterview } from '../../server/services/application-interview-schedule';
import { getCandidateCard } from '../../server/services/candidate-card';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  addApplication,
  addCandidate,
  addUser,
  addVacancy,
  addVertical,
  problem,
  type Args,
  type Identity,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { TEST_APP_URL } from '../support/auth-fakes';
import {
  auditsOf,
  closeScenario,
  eventsOf,
  interviewsOf,
  MEET,
  recounted,
  stored,
  type ScenarioOptions,
} from '../support/close-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

const ACTIONS = [
  'CHANGE_SCREENING',
  'INTERVIEW_UPDATE',
  'MARK_NO_SHOW',
  'SCHEDULE_TL_INTERVIEW',
];

function release() {
  const lists = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];
  beforeAll(() => {
    for (const list of lists) list.push(...ACTIONS);
  });
  afterAll(() => {
    for (const list of lists)
      for (const action of ACTIONS) list.splice(list.indexOf(action), 1);
  });
}

const OTHER_MEET = 'https://meet.google.com/xyz-abcd-efg';
const HOUR = 3_600_000;

const OPERATIONS = {
  'change-screening': {
    schema: changeScreeningSchema,
    service: changeScreening,
    stage: 'IN_WORK',
    body: { meetUrl: OTHER_MEET },
  },
  'interview-update': {
    schema: interviewUpdateSchema,
    service: updateTlInterview,
    stage: 'TL_INTERVIEW',
    body: { meetUrl: OTHER_MEET },
  },
  'interview-no-show': {
    schema: interviewNoShowSchema,
    service: markInterviewNoShow,
    stage: 'TL_INTERVIEW',
    body: { who: 'CANDIDATE' },
  },
} as const;
type Operation = keyof typeof OPERATIONS;

function send(args: Args, identity: Identity, operation: Operation) {
  const { schema: body, service } = OPERATIONS[operation];
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const route = defineRoute(
    {
      method: 'POST',
      path: `/applications/{applicationId}/${operation}`,
      operationId: 'interviewWrite',
      permission: 'application.read',
      requireGrant: 'application.interview.manage',
      idempotent: true,
      summary: operation,
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body,
      response: applicationSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body: input, idempotencyKey }) =>
      service(ctx, params.applicationId, input as never, idempotencyKey),
  );
  return (applicationId: string, input: object, key: string = randomUUID()) =>
    route(
      new Request(
        `${TEST_APP_URL}/api/v1/applications/${applicationId}/${operation}`,
        {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'content-type': 'application/json',
            'x-csrf-protection': '1',
            'idempotency-key': key,
          },
          body: JSON.stringify(input),
        },
      ),
      { params: Promise.resolve({ applicationId }) },
    );
}

const vacancyState = (args: Args, status: 'ON_HOLD' | 'CANCELLED') => {
  const closedAt = status === 'CANCELLED' ? args.ctx.clock.now() : null;
  return { status, closedAt, cancelledAt: closedAt };
};

const serviceContext = (
  args: Args,
  userId: string,
  role: RoleCode,
  verticalId: string | null,
) => ({
  ...args.ctx,
  identity: {
    authUserId: randomUUID(),
    sessionId: randomUUID(),
    aal: 'aal2' as const,
  },
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [{ role, verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
});

async function scenario(
  args: Args,
  stage: 'IN_WORK' | 'TL_INTERVIEW',
  options: ScenarioOptions & { startsIn?: number } = {},
) {
  const s = await closeScenario(args, {
    ...options,
    stage: stage === 'IN_WORK' ? 'IN_WORK' : 'SUBMITTED_TO_TL',
  });
  const startsAt = new Date(
    args.ctx.clock.now().getTime() + (options.startsIn ?? 48 * HOUR),
  );
  if (stage === 'TL_INTERVIEW') {
    await args.ctx.db
      .update(schema.application)
      .set({ stage: 'TL_INTERVIEW', maxStageReached: 4 })
      .where(eq(schema.application.id, s.application.id));
    await args.ctx.db.insert(schema.interview).values({
      applicationId: s.application.id,
      kind: 'TL_INTERVIEW',
      meetUrl: MEET,
      scheduledAt: startsAt,
      interviewerId: s.teamLead.id,
      createdBy: args.user.id,
      createdAt: args.ctx.clock.now(),
    });
    await recountStageCounts(args.ctx.db);
  }
  return { ...s, startsAt };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

const at = (args: Args, offset: number) =>
  new Date(args.ctx.clock.now().getTime() + offset).toISOString();

const body = (input: object, expectedVersion = 1) => ({
  expectedVersion,
  ...input,
});

const current = async (args: Args, s: Scenario, kind = 'TL_INTERVIEW') =>
  (await interviewsOf(args, s.application.id)).filter(
    (row) => row.kind === kind,
  );

const requestsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.rescheduleRequest)
    .where(eq(schema.rescheduleRequest.applicationId, applicationId))
    .orderBy(asc(schema.rescheduleRequest.createdAt));

async function openRequest(args: Args, s: Scenario) {
  const [row] = await current(args, s);
  await args.ctx.db
    .update(schema.interview)
    .set({ status: 'RESCHEDULE_PENDING' })
    .where(eq(schema.interview.id, row!.id));
  await args.ctx.db.insert(schema.rescheduleRequest).values({
    interviewId: row!.id,
    applicationId: s.application.id,
    requestedBy: s.teamLead.id,
    slots: [{ startsAt: at(args, 72 * HOUR) }],
  });
}

async function succeed(
  args: Args,
  s: Scenario,
  operation: Operation,
  input: object,
  version = 1,
) {
  const response = await send(
    args,
    args.identity,
    operation,
  )(s.application.id, body(input, version));
  expect(response.status).toBe(200);
}

async function refused(
  args: Args,
  s: Scenario,
  operation: Operation,
  input: object,
  status: number,
  code: string,
) {
  const response = await send(
    args,
    args.identity,
    operation,
  )(s.application.id, body(input));
  expect(response.status).toBe(status);
  const failure = await problem(response);
  expect(failure.code).toBe(code);
  return failure;
}

const untouched = async (args: Args, s: Scenario) => {
  expect((await stored(args, s.application.id)).version).toBe(1);
  expect(await eventsOf(args, s.application.id)).toHaveLength(0);
  expect(await auditsOf(args, s.application.id)).toHaveLength(0);
};

async function people(args: Args, s: Scenario) {
  const user = (
    role: Parameters<typeof addUser>[1],
    verticalId: string | null,
    aal?: 'aal2',
  ) => addUser(args, role, verticalId, aal ? { aal } : {});
  return {
    admin: (await user('ADMIN', null, 'aal2')).identity,
    head: s.head.identity,
    owner: args.identity,
    sourcer: s.colleague.identity,
    teamLead: s.teamLead.identity,
    hr: (await user('HR', s.verticalId, 'aal2')).identity,
    headHr: (await user('HEAD_HR', s.verticalId, 'aal2')).identity,
    finance: (await user('FINANCE', null, 'aal2')).identity,
    otherVertical: (await user('HEAD_RECRUITER', await addVertical(args)))
      .identity,
  };
}

const REFUSED = {
  sourcer: 403,
  teamLead: 403,
  hr: 403,
  headHr: 403,
  finance: 404,
  otherVertical: 404,
} as const;

const started = (operation: Operation) =>
  operation === 'interview-no-show' ? { startsIn: -HOUR } : {};

describe('interview changes before their dialogs exist [ADR-025 §14.1]', () => {
  it.each(Object.keys(OPERATIONS) as Operation[])(
    '%s refuses the owner as a held action and writes nothing',
    async (operation) => {
      await fixture.run(async (args) => {
        const s = await scenario(
          args,
          OPERATIONS[operation].stage,
          started(operation),
        );
        await refused(
          args,
          s,
          operation,
          OPERATIONS[operation].body,
          409,
          'INVALID_TRANSITION',
        );
        await untouched(args, s);
      });
    },
  );
});

describe('interview changes once released [PIPE-04, RESCH-04, RESCH-05]', () => {
  release();

  it.each(
    (Object.keys(OPERATIONS) as Operation[]).flatMap((operation) =>
      (['admin', 'head', 'owner'] as const).map(
        (name) => [operation, name] as const,
      ),
    ),
  )('%s is allowed for %s', async (operation, name) => {
    await fixture.run(async (args) => {
      const s = await scenario(
        args,
        OPERATIONS[operation].stage,
        started(operation),
      );
      const who = await people(args, s);
      const response = await send(
        args,
        who[name],
        operation,
      )(s.application.id, body(OPERATIONS[operation].body));
      expect(response.status).toBe(200);
    });
  });

  it.each(Object.keys(OPERATIONS) as Operation[])(
    '%s is denied to every other role and writes nothing',
    async (operation) => {
      await fixture.run(async (args) => {
        const s = await scenario(
          args,
          OPERATIONS[operation].stage,
          started(operation),
        );
        const who = await people(args, s);
        for (const [name, status] of Object.entries(REFUSED))
          expect(
            (
              await send(
                args,
                who[name as keyof typeof REFUSED],
                operation,
              )(s.application.id, body(OPERATIONS[operation].body))
            ).status,
            name,
          ).toBe(status);
        await untouched(args, s);
      });
    },
  );

  it('moves the screening call: a new revision, a time audit, no addressee, also into the past', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'IN_WORK');
      const past = at(args, -24 * HOUR);
      await succeed(args, s, 'change-screening', { scheduledAt: past });
      const [row] = await current(args, s, 'SCREENING');
      expect(row).toMatchObject({ status: 'SCHEDULED', scheduleRevision: 2 });
      expect(row!.scheduledAt.toISOString()).toBe(past);
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'IN_WORK',
        version: 2,
      });
      const [event] = await eventsOf(args, s.application.id);
      expect(event!.type).toBe('interview.updated');
      expect(event!.payload).toMatchObject({
        kind: 'SCREENING',
        linkChanged: false,
        durationMinutes: null,
      });
      expect(event!.payload).not.toHaveProperty('recipientUserIds');
      expect((await auditsOf(args, s.application.id))[0]!.action).toBe(
        'application.interview_updated',
      );
      expect(await recounted(args, s.vacancyId)).toEqual({ IN_WORK: 1 });
    });
  });

  it.each([
    ['a new link', { meetUrl: OTHER_MEET }, 2, true],
    ['a new duration', { durationMinutes: 60 }, 1, false],
  ])(
    'records %s as a change of the meeting data',
    async (_name, input, revision, addressed) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, 'TL_INTERVIEW');
        await succeed(args, s, 'interview-update', input);
        const [row] = await current(args, s);
        expect(row!.scheduleRevision).toBe(revision);
        const [event] = await eventsOf(args, s.application.id);
        expect(
          (event!.payload as { recipientUserIds?: string[] }).recipientUserIds,
        ).toEqual(addressed ? [s.teamLead.id] : undefined);
        expect((await auditsOf(args, s.application.id))[0]!.action).toBe(
          'application.interview_details_updated',
        );
      });
    },
  );

  it('stores a new time across the Kyiv clock change as the instant and tells the Team Lead', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'TL_INTERVIEW');
      await succeed(args, s, 'interview-update', {
        scheduledAt: '2027-03-28T04:00:00+03:00',
      });
      const [row] = await current(args, s);
      expect(row!.scheduledAt.toISOString()).toBe('2027-03-28T01:00:00.000Z');
      const [event] = await eventsOf(args, s.application.id);
      expect(event!.payload).toMatchObject({
        previousAt: s.startsAt.toISOString(),
        scheduledAt: '2027-03-28T01:00:00.000Z',
        recipientUserIds: [s.teamLead.id],
      });
    });
  });

  it('closes a pending request when the time changes', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'TL_INTERVIEW');
      await openRequest(args, s);
      await succeed(args, s, 'interview-update', {
        scheduledAt: at(args, 96 * HOUR),
      });
      expect((await current(args, s))[0]!.status).toBe('SCHEDULED');
      expect(await requestsOf(args, s.application.id)).toMatchObject([
        { status: 'CANCELLED', closedReason: 'TIME_CHANGED' },
      ]);
    });
  });

  it.each([
    ['the link only', { meetUrl: OTHER_MEET }],
    ['the duration only', { durationMinutes: 30 }],
  ])(
    'keeps a pending request and its state when %s changes [RESCH-05, D200-10]',
    async (_, change) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, 'TL_INTERVIEW');
        await openRequest(args, s);
        await succeed(args, s, 'interview-update', change);
        const [row] = await current(args, s);
        expect(row).toMatchObject({ status: 'RESCHEDULE_PENDING', ...change });
        expect(row!.scheduledAt).toEqual(s.startsAt);
        expect(await requestsOf(args, s.application.id)).toMatchObject([
          { status: 'PENDING_RECRUITER', closedReason: null },
        ]);
        expect(
          (await auditsOf(args, s.application.id)).map((a) => a.action),
        ).toEqual(['application.interview_details_updated']);
      });
    },
  );

  it.each([
    ['link', () => ({ meetUrl: MEET })],
    ['duration', () => ({ durationMinutes: 45 })],
    ['time', (s: Scenario) => ({ scheduledAt: s.startsAt.toISOString() })],
  ])(
    'refuses the same %s as unchanged while a request is pending and keeps the request',
    async (_, same) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, 'TL_INTERVIEW');
        await openRequest(args, s);
        const failure = await refused(
          args,
          s,
          'interview-update',
          same(s),
          400,
          'VALIDATION_FAILED',
        );
        expect(failure.errors).toEqual([
          { path: 'body.scheduledAt', code: 'unchanged' },
        ]);
        expect((await current(args, s))[0]!.status).toBe('RESCHEDULE_PENDING');
        expect(await requestsOf(args, s.application.id)).toMatchObject([
          { status: 'PENDING_RECRUITER' },
        ]);
        await untouched(args, s);
      });
    },
  );

  it('refuses a past time, an unchanged body, a started interview and a stale version', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'TL_INTERVIEW');
      const past = await refused(
        args,
        s,
        'interview-update',
        { scheduledAt: at(args, -HOUR) },
        400,
        'VALIDATION_FAILED',
      );
      expect(past.errors).toEqual([
        { path: 'body.scheduledAt', code: 'time_in_past' },
      ]);
      const same = await refused(
        args,
        s,
        'interview-update',
        { meetUrl: MEET },
        400,
        'VALIDATION_FAILED',
      );
      expect(same.errors).toEqual([
        { path: 'body.scheduledAt', code: 'unchanged' },
      ]);
      const stale = await send(
        args,
        args.identity,
        'interview-update',
      )(s.application.id, body({ meetUrl: OTHER_MEET }, 7));
      expect((await problem(stale)).code).toBe('STALE_STATE');
      await args.ctx.db
        .update(schema.interview)
        .set({ scheduledAt: new Date(at(args, -HOUR)) })
        .where(eq(schema.interview.applicationId, s.application.id));
      await refused(
        args,
        s,
        'interview-update',
        { meetUrl: OTHER_MEET },
        409,
        'INTERVIEW_ALREADY_STARTED',
      );
      await untouched(args, s);
    });
  });

  it('replays one write for the same key and refuses the key for another body', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'TL_INTERVIEW');
      const route = send(args, args.identity, 'interview-update');
      const key = randomUUID();
      for (let attempt = 0; attempt < 2; attempt += 1)
        expect(
          (await route(s.application.id, body({ meetUrl: OTHER_MEET }), key))
            .status,
        ).toBe(200);
      const other = await route(
        s.application.id,
        body({ durationMinutes: 30 }),
        key,
      );
      expect((await problem(other)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
      expect((await stored(args, s.application.id)).version).toBe(2);
    });
  });

  it.each([
    ['change-screening', 'IN_WORK'],
    ['interview-update', 'TL_INTERVIEW'],
  ] as const)(
    '%s works on a paused vacancy and not on a cancelled one',
    async (operation, stage) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, stage);
        const status = (value: 'ON_HOLD' | 'CANCELLED') =>
          args.ctx.db
            .update(schema.vacancy)
            .set(vacancyState(args, value))
            .where(eq(schema.vacancy.id, s.vacancyId));
        await status('ON_HOLD');
        await succeed(args, s, operation, { meetUrl: OTHER_MEET });
        await status('CANCELLED');
        const response = await send(
          args,
          args.identity,
          operation,
        )(s.application.id, body({ meetUrl: MEET }, 2));
        expect((await problem(response)).code).toBe('VACANCY_NOT_OPEN');
      });
    },
  );

  it.each([
    ['CANDIDATE', 'NO_SHOW_CANDIDATE'],
    ['TL', 'NO_SHOW_TL'],
  ] as const)(
    'records a no-show of %s, closes the request with a history row, also on a cancelled vacancy',
    async (who, status) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, 'TL_INTERVIEW', { startsIn: -HOUR });
        await openRequest(args, s);
        await args.ctx.db
          .update(schema.vacancy)
          .set(vacancyState(args, 'CANCELLED'))
          .where(eq(schema.vacancy.id, s.vacancyId));
        await succeed(args, s, 'interview-no-show', { who });
        expect((await current(args, s))[0]!.status).toBe(status);
        expect(await requestsOf(args, s.application.id)).toMatchObject([
          { status: 'CANCELLED', closedReason: 'NO_SHOW' },
        ]);
        const events = await eventsOf(args, s.application.id);
        expect(events.map(({ type, payload }) => [type, payload])).toEqual([
          [
            'interview.reschedule_answered',
            expect.objectContaining({ outcome: 'CLOSED_BY_NO_SHOW' }),
          ],
          ['interview.no_show', expect.objectContaining({ who })],
        ]);
        expect(events[1]!.payload).not.toHaveProperty('recipientUserIds');
        expect((await auditsOf(args, s.application.id))[0]!.action).toBe(
          'application.no_show',
        );
      });
    },
  );

  it('refuses a no-show before the start', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'TL_INTERVIEW');
      await refused(
        args,
        s,
        'interview-no-show',
        { who: 'CANDIDATE' },
        409,
        'INTERVIEW_NOT_STARTED',
      );
      await untouched(args, s);
    });
  });

  it('plans a new appointment after a no-show: a new row, the old mark stays, the Team Lead is addressed', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'TL_INTERVIEW', { startsIn: -HOUR });
      await succeed(args, s, 'interview-no-show', { who: 'CANDIDATE' });
      const response = await send(
        args,
        args.identity,
        'interview-update',
      )(s.application.id, body({ meetUrl: OTHER_MEET }, 2));
      expect((await problem(response)).errors).toEqual([
        { path: 'body.scheduledAt', code: 'time_in_past' },
      ]);
      const next = at(args, 24 * HOUR);
      await succeed(args, s, 'interview-update', { scheduledAt: next }, 2);
      const rows = await current(args, s);
      expect(rows.map((row) => row.status).sort()).toEqual([
        'NO_SHOW_CANDIDATE',
        'SCHEDULED',
      ]);
      expect(rows.find((row) => row.status === 'SCHEDULED')).toMatchObject({
        meetUrl: MEET,
        interviewerId: s.teamLead.id,
      });
      const events = await eventsOf(args, s.application.id);
      expect(events.at(-1)).toMatchObject({
        type: 'interview.scheduled',
        payload: {
          scheduledAt: next,
          recipientUserIds: [s.teamLead.id],
        },
      });
      expect((await auditsOf(args, s.application.id)).at(-1)!.action).toBe(
        'application.interview_updated',
      );
    });
  });

  it('counts the candidate no-shows over all applications and shows the count only to a manager of the interview', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 'TL_INTERVIEW', { startsIn: -HOUR });
      await succeed(args, s, 'interview-no-show', { who: 'CANDIDATE' });
      const earlier = await addApplication(args, {
        candidateId: s.candidateId,
        vacancyId: await addVacancy(args, {
          verticalId: s.verticalId,
          positionId: null,
          createdBy: s.head.id,
          status: 'CANCELLED',
        }),
        verticalId: s.verticalId,
        positionId: null,
        ownerId: args.user.id,
        sourcerId: s.colleague.id,
        stage: 'WITHDRAWN',
      });
      await args.ctx.db.insert(schema.interview).values([
        {
          applicationId: earlier.id,
          kind: 'TL_INTERVIEW',
          status: 'NO_SHOW_CANDIDATE',
          meetUrl: MEET,
          scheduledAt: s.startsAt,
          interviewerId: s.teamLead.id,
          createdBy: args.user.id,
        },
        {
          applicationId: earlier.id,
          kind: 'TL_INTERVIEW',
          status: 'NO_SHOW_TL',
          meetUrl: MEET,
          scheduledAt: s.startsAt,
          interviewerId: s.teamLead.id,
          createdBy: args.user.id,
        },
      ]);
      const cardOf = async (userId: string, role: RoleCode) => {
        const card = await getCandidateCard(
          serviceContext(args, userId, role, s.verticalId),
          s.candidateId,
        );
        return card.applications.find((item) => item.id === s.application.id)!;
      };
      expect((await cardOf(args.user.id, 'RECRUITER')).candidateNoShows).toBe(
        2,
      );
      expect(await cardOf(s.teamLead.id, 'TEAM_LEAD')).not.toHaveProperty(
        'candidateNoShows',
      );
    });
  });

  it.each(['RECRUITER', 'ADMIN'] as const)(
    'leaves a no-show from before a transfer out of the count for %s',
    async (role) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, 'TL_INTERVIEW', { startsIn: -HOUR });
        const former = await addVertical(args);
        const head = await addUser(args, 'HEAD_RECRUITER', former);
        const moved = await addCandidate(args, {
          verticalId: former,
          sourcerId: s.colleague.id,
        });
        const old = await addApplication(args, {
          candidateId: moved,
          vacancyId: await addVacancy(args, {
            verticalId: former,
            positionId: null,
            createdBy: head.id,
            status: 'CANCELLED',
          }),
          verticalId: former,
          positionId: null,
          ownerId: args.user.id,
          sourcerId: s.colleague.id,
          stage: 'WITHDRAWN',
        });
        await args.ctx.db.insert(schema.interview).values({
          applicationId: old.id,
          kind: 'TL_INTERVIEW',
          status: 'NO_SHOW_CANDIDATE',
          meetUrl: MEET,
          scheduledAt: s.startsAt,
          interviewerId: s.teamLead.id,
          createdBy: args.user.id,
        });
        await args.ctx.db
          .update(schema.candidate)
          .set({ verticalId: s.verticalId })
          .where(eq(schema.candidate.id, moved));
        await args.ctx.db
          .update(schema.application)
          .set({ candidateId: moved })
          .where(eq(schema.application.id, s.application.id));
        const viewer =
          role === 'ADMIN'
            ? (await addUser(args, 'ADMIN', null, { aal: 'aal2' })).id
            : args.user.id;
        const card = await getCandidateCard(
          serviceContext(
            args,
            viewer,
            role,
            role === 'ADMIN' ? null : s.verticalId,
          ),
          moved,
        );
        expect(
          card.applications.find((item) => item.id === s.application.id)!
            .candidateNoShows,
        ).toBe(0);
      });
    },
  );

  it('addresses a scheduled interview to the Team Lead on the stage change only [D93, ADR-025 §9]', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      await scheduleTlInterview(
        serviceContext(args, args.user.id, 'RECRUITER', s.verticalId),
        s.application.id,
        {
          expectedVersion: 1,
          scheduledAt: at(args, 24 * HOUR),
          meetUrl: MEET,
          durationMinutes: 45,
        },
        randomUUID(),
      );
      const events = await eventsOf(args, s.application.id);
      expect(
        events.map((event) => [
          event.type,
          (event.payload as { recipientUserIds?: string[] }).recipientUserIds,
        ]),
      ).toEqual([
        ['application.stage_changed', [s.teamLead.id]],
        ['interview.scheduled', undefined],
      ]);
    });
  });
});
