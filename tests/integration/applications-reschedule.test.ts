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
  rescheduleAcceptCounterSchema,
  rescheduleConfirmSchema,
  rescheduleProposalSchema,
} from '../../lib/schemas/interview';
import { buildAuthContext } from '../../server/authz/context';
import type { RoleCode, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  acceptRescheduleCounter,
  confirmReschedule,
  counterReschedule,
  requestReschedule,
} from '../../server/services/application-reschedule';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  addUser,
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
  stored,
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

const ACTIONS = ['CONFIRM_RESCHEDULE', 'TL_CONFIRM_COUNTER'];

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

const HOUR = 3_600_000;
const OTHER_MEET = 'https://meet.google.com/xyz-abcd-efg';
const COMMENT = 'Не зможу у цей час';

const at = (args: Args, offset: number) =>
  new Date(args.ctx.clock.now().getTime() + offset).toISOString();

const OPERATIONS = {
  'reschedule-request': {
    schema: rescheduleProposalSchema,
    service: requestReschedule,
    grant: 'application.interview.reschedule_request',
    pending: null,
    side: 'teamLead',
    body: (args: Args) => ({
      slots: [{ startsAt: at(args, 72 * HOUR) }],
      comment: COMMENT,
    }),
  },
  'reschedule-counter': {
    schema: rescheduleProposalSchema,
    service: counterReschedule,
    grant: 'application.interview.manage',
    pending: 'PENDING_RECRUITER',
    side: 'recruiting',
    body: (args: Args) => ({
      slots: [{ startsAt: at(args, 96 * HOUR) }],
      comment: COMMENT,
    }),
  },
  'reschedule-confirm': {
    schema: rescheduleConfirmSchema,
    service: confirmReschedule,
    grant: 'application.interview.manage',
    pending: 'PENDING_RECRUITER',
    side: 'recruiting',
    body: () => ({ slotIndex: 0 }),
  },
  'reschedule-accept-counter': {
    schema: rescheduleAcceptCounterSchema,
    service: acceptRescheduleCounter,
    grant: 'application.interview.reschedule_request',
    pending: 'PENDING_TL',
    side: 'teamLead',
    body: () => ({ slotIndex: 0 }),
  },
} as const;
type Operation = keyof typeof OPERATIONS;
const EVERY = Object.keys(OPERATIONS) as Operation[];

function send(args: Args, identity: Identity, operation: Operation) {
  const { schema: body, service, grant } = OPERATIONS[operation];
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
      operationId: 'rescheduleWrite',
      permission: 'application.read',
      requireGrant: grant,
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

async function scenario(args: Args, startsIn = 48 * HOUR) {
  const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
  const startsAt = new Date(args.ctx.clock.now().getTime() + startsIn);
  await args.ctx.db
    .update(schema.application)
    .set({ stage: 'TL_INTERVIEW', maxStageReached: 4 })
    .where(eq(schema.application.id, s.application.id));
  const [interview] = await args.ctx.db
    .insert(schema.interview)
    .values({
      applicationId: s.application.id,
      kind: 'TL_INTERVIEW',
      meetUrl: MEET,
      scheduledAt: startsAt,
      interviewerId: s.teamLead.id,
      createdBy: args.user.id,
      createdAt: args.ctx.clock.now(),
    })
    .returning({ id: schema.interview.id });
  await recountStageCounts(args.ctx.db);
  return { ...s, startsAt, interviewId: interview!.id };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

async function pending(
  args: Args,
  s: Scenario,
  status: 'PENDING_RECRUITER' | 'PENDING_TL' | null,
  slotIn = 72 * HOUR,
) {
  if (!status) return;
  await args.ctx.db
    .update(schema.interview)
    .set({ status: 'RESCHEDULE_PENDING' })
    .where(eq(schema.interview.id, s.interviewId));
  const slots = [{ startsAt: at(args, slotIn) }];
  await args.ctx.db.insert(schema.rescheduleRequest).values({
    interviewId: s.interviewId,
    applicationId: s.application.id,
    requestedBy: s.teamLead.id,
    status,
    slots,
    ...(status === 'PENDING_TL' ? { counterSlots: slots } : {}),
    createdAt: new Date(args.ctx.clock.now().getTime() - HOUR),
  });
}

const interviewOf = async (args: Args, s: Scenario) =>
  (await interviewsOf(args, s.application.id)).find(
    (row) => row.id === s.interviewId,
  )!;

const requestsOf = (args: Args, s: Scenario) =>
  args.ctx.db
    .select()
    .from(schema.rescheduleRequest)
    .where(eq(schema.rescheduleRequest.applicationId, s.application.id))
    .orderBy(asc(schema.rescheduleRequest.createdAt));

const versionOf = async (args: Args, s: Scenario) =>
  (await stored(args, s.application.id)).version;

async function succeed(
  args: Args,
  s: Scenario,
  identity: Identity,
  operation: Operation,
  input: object,
) {
  const response = await send(
    args,
    identity,
    operation,
  )(s.application.id, {
    expectedVersion: await versionOf(args, s),
    ...input,
  });
  expect(response.status, operation).toBe(200);
  return response;
}

async function refused(
  args: Args,
  s: Scenario,
  identity: Identity,
  operation: Operation,
  input: object,
  status: number,
  code: string,
) {
  const version = await versionOf(args, s);
  const events = (await eventsOf(args, s.application.id)).length;
  const requests = await requestsOf(args, s);
  const response = await send(
    args,
    identity,
    operation,
  )(s.application.id, { expectedVersion: version, ...input });
  expect(response.status, operation).toBe(status);
  const failure = await problem(response);
  expect(failure.code).toBe(code);
  expect(await versionOf(args, s)).toBe(version);
  expect(await eventsOf(args, s.application.id)).toHaveLength(events);
  expect(await requestsOf(args, s)).toEqual(requests);
  return failure;
}

const actorOf = (args: Args, s: Scenario, operation: Operation) =>
  OPERATIONS[operation].side === 'teamLead'
    ? s.teamLead.identity
    : args.identity;

async function people(args: Args, s: Scenario) {
  const user = (
    role: Parameters<typeof addUser>[1],
    verticalId: string | null,
  ) => addUser(args, role, verticalId, { aal: 'aal2' });
  return {
    admin: (await user('ADMIN', null)).identity,
    head: s.head.identity,
    owner: args.identity,
    sourcer: s.colleague.identity,
    teamLead: s.teamLead.identity,
    otherTeamLead: (await user('TEAM_LEAD', s.verticalId)).identity,
    hr: (await user('HR', s.verticalId)).identity,
    headHr: (await user('HEAD_HR', s.verticalId)).identity,
    finance: (await user('FINANCE', null)).identity,
    otherVertical: (await user('HEAD_RECRUITER', await addVertical(args)))
      .identity,
  };
}
type Person = keyof Awaited<ReturnType<typeof people>>;

const ALLOWED: Record<'teamLead' | 'recruiting', readonly Person[]> = {
  teamLead: ['admin', 'teamLead'],
  recruiting: ['admin', 'head', 'owner'],
};
const DENIED: Record<
  'teamLead' | 'recruiting',
  Partial<Record<Person, number>>
> = {
  teamLead: {
    head: 403,
    owner: 403,
    sourcer: 403,
    otherTeamLead: 404,
    hr: 403,
    headHr: 403,
    finance: 404,
    otherVertical: 403,
  },
  recruiting: {
    teamLead: 403,
    sourcer: 403,
    otherTeamLead: 403,
    hr: 403,
    headHr: 403,
    finance: 404,
    otherVertical: 404,
  },
};

const serviceContext = (
  args: Args,
  userId: string,
  role: RoleCode,
  verticalId: string,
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

describe('reschedule writes before their dialogs exist [ADR-025 §15]', () => {
  it.each(
    EVERY.filter((operation) =>
      ['reschedule-confirm', 'reschedule-accept-counter'].includes(operation),
    ),
  )(
    '%s refuses its permitted actor as a held action and writes nothing',
    async (operation) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        await pending(args, s, OPERATIONS[operation].pending);
        await refused(
          args,
          s,
          actorOf(args, s, operation),
          operation,
          OPERATIONS[operation].body(args),
          409,
          'INVALID_TRANSITION',
        );
      });
    },
  );
});

describe('reschedule writes [RESCH-01..03, D202]', () => {
  release();

  it.each(
    EVERY.flatMap((operation) =>
      ALLOWED[OPERATIONS[operation].side].map(
        (name) => [operation, name] as const,
      ),
    ),
  )('%s is allowed for %s', async (operation, name) => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await pending(args, s, OPERATIONS[operation].pending);
      const who = await people(args, s);
      await succeed(
        args,
        s,
        who[name],
        operation,
        OPERATIONS[operation].body(args),
      );
    });
  });

  it.each(EVERY)(
    '%s is denied to every other role and writes nothing',
    async (operation) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        await pending(args, s, OPERATIONS[operation].pending);
        const who = await people(args, s);
        for (const [name, status] of Object.entries(
          DENIED[OPERATIONS[operation].side],
        ))
          await refused(
            args,
            s,
            who[name as Person],
            operation,
            OPERATIONS[operation].body(args),
            status,
            status === 403 ? 'FORBIDDEN' : 'NOT_FOUND',
          );
      });
    },
  );

  it('walks request, counter-proposal and acceptance and keeps the comment in the personal part', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const offered = at(args, 72 * HOUR);
      const countered = at(args, 96 * HOUR);
      await succeed(args, s, s.teamLead.identity, 'reschedule-request', {
        slots: [{ startsAt: offered }],
        comment: COMMENT,
      });
      expect(await interviewOf(args, s)).toMatchObject({
        status: 'RESCHEDULE_PENDING',
        scheduledAt: s.startsAt,
        scheduleRevision: 1,
      });
      await succeed(args, s, args.identity, 'reschedule-counter', {
        slots: [{ startsAt: countered }],
        comment: COMMENT,
      });
      expect((await requestsOf(args, s))[0]).toMatchObject({
        status: 'PENDING_TL',
        slots: [{ startsAt: offered }],
        counterSlots: [{ startsAt: countered }],
        answeredBy: args.user.id,
      });
      await succeed(args, s, s.teamLead.identity, 'reschedule-accept-counter', {
        slotIndex: 0,
      });
      expect((await requestsOf(args, s))[0]).toMatchObject({
        status: 'CONFIRMED',
        confirmedSlotAt: new Date(countered),
        answeredBy: s.teamLead.id,
      });
      expect(await interviewOf(args, s)).toMatchObject({
        status: 'SCHEDULED',
        scheduledAt: new Date(countered),
        scheduleRevision: 2,
        meetUrl: MEET,
      });
      const events = await eventsOf(args, s.application.id);
      expect(events.map((event) => event.type)).toEqual([
        'interview.reschedule_requested',
        'interview.reschedule_answered',
        'interview.reschedule_answered',
        'interview.updated',
      ]);
      expect(events.map((event) => event.payload)).toMatchObject([
        { slots: [offered] },
        { outcome: 'COUNTERED' },
        { outcome: 'CONFIRMED' },
        {
          previousAt: s.startsAt.toISOString(),
          scheduledAt: countered,
          linkChanged: false,
        },
      ]);
      expect(events.at(-1)!.payload).not.toHaveProperty('recipientUserIds');
      expect(
        (await auditsOf(args, s.application.id)).map((row) => row.action),
      ).toEqual([
        'application.reschedule_requested',
        'application.reschedule_answered',
        'application.reschedule_answered',
      ]);
      const comments = await args.ctx.db.select().from(schema.entityEventPii);
      expect(JSON.stringify(comments, bigints)).toContain(COMMENT);
      expect(JSON.stringify(events, bigints)).not.toContain(COMMENT);
    });
  });

  it('confirms a slot with a new link and addresses the changed time to the Team Lead', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await pending(args, s, 'PENDING_RECRUITER');
      await succeed(args, s, args.identity, 'reschedule-confirm', {
        slotIndex: 0,
        meetUrl: OTHER_MEET,
      });
      expect(await interviewOf(args, s)).toMatchObject({
        status: 'SCHEDULED',
        meetUrl: OTHER_MEET,
        scheduleRevision: 2,
      });
      const updated = (await eventsOf(args, s.application.id)).at(-1)!;
      expect(updated.type).toBe('interview.updated');
      expect(updated.payload).toMatchObject({
        linkChanged: true,
        recipientUserIds: [s.teamLead.id],
      });
    });
  });

  it('replaces a counter-proposal with a new request and escalates from the second one, to active Head Recruiters of the vertical only', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await addUser(args, 'HEAD_RECRUITER', s.verticalId, { active: false });
      await addUser(args, 'HEAD_RECRUITER', s.verticalId, {
        activated: false,
      });
      await addUser(args, 'HEAD_RECRUITER', await addVertical(args));
      const proposal = () => OPERATIONS['reschedule-request'].body(args);
      await succeed(
        args,
        s,
        s.teamLead.identity,
        'reschedule-request',
        proposal(),
      );
      const typesAfter = async () =>
        (await eventsOf(args, s.application.id)).map((event) => event.type);
      expect(await typesAfter()).not.toContain(
        'interview.reschedule_escalated',
      );
      await succeed(args, s, args.identity, 'reschedule-counter', {
        slots: [{ startsAt: at(args, 96 * HOUR) }],
        comment: COMMENT,
      });
      await succeed(
        args,
        s,
        s.teamLead.identity,
        'reschedule-request',
        proposal(),
      );
      expect(
        (await requestsOf(args, s)).map((row) => [
          row.status,
          row.closedReason,
        ]),
      ).toEqual([
        ['CANCELLED', 'SUPERSEDED'],
        ['PENDING_RECRUITER', null],
      ]);
      const escalated = (await eventsOf(args, s.application.id)).filter(
        (event) => event.type === 'interview.reschedule_escalated',
      );
      expect(escalated.map((event) => event.payload)).toMatchObject([
        { recipientUserIds: [s.head.id] },
      ]);
    });
  });

  it('refuses a second request while the first waits for the recruiter', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await pending(args, s, 'PENDING_RECRUITER');
      await refused(
        args,
        s,
        s.teamLead.identity,
        'reschedule-request',
        OPERATIONS['reschedule-request'].body(args),
        409,
        'INVALID_TRANSITION',
      );
    });
  });

  it.each(['reschedule-request', 'reschedule-counter'] as const)(
    '%s refuses a past slot on the slots field',
    async (operation) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        await pending(args, s, OPERATIONS[operation].pending);
        const failure = await refused(
          args,
          s,
          actorOf(args, s, operation),
          operation,
          { slots: [{ startsAt: at(args, -HOUR) }], comment: COMMENT },
          400,
          'VALIDATION_FAILED',
        );
        expect(failure.errors).toEqual([
          { path: 'body.slots', code: 'time_in_past' },
        ]);
      });
    },
  );

  it.each(['reschedule-confirm', 'reschedule-accept-counter'] as const)(
    '%s refuses a past slot, a missing slot and a missing request',
    async (operation) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const actor = actorOf(args, s, operation);
        await refused(
          args,
          s,
          actor,
          operation,
          { slotIndex: 0 },
          409,
          'NO_RESCHEDULE_PENDING',
        );
        await pending(args, s, OPERATIONS[operation].pending, -HOUR);
        await refused(
          args,
          s,
          actor,
          operation,
          { slotIndex: 0 },
          409,
          'SLOT_IN_PAST',
        );
        const failure = await refused(
          args,
          s,
          actor,
          operation,
          { slotIndex: 2 },
          400,
          'VALIDATION_FAILED',
        );
        expect(failure.errors).toEqual([
          { path: 'body.slotIndex', code: 'invalid_slot' },
        ]);
        expect(await interviewOf(args, s)).toMatchObject({
          status: 'RESCHEDULE_PENDING',
          scheduledAt: s.startsAt,
        });
      });
    },
  );

  it('refuses a request once the interview started, and still lets the recruiter confirm an older one', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, -HOUR);
      await refused(
        args,
        s,
        s.teamLead.identity,
        'reschedule-request',
        OPERATIONS['reschedule-request'].body(args),
        409,
        'INTERVIEW_ALREADY_STARTED',
      );
      await pending(args, s, 'PENDING_RECRUITER');
      await succeed(args, s, args.identity, 'reschedule-confirm', {
        slotIndex: 0,
      });
    });
  });

  it.each(EVERY)('%s is allowed on a vacancy on hold', async (operation) => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await pending(args, s, OPERATIONS[operation].pending);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'ON_HOLD' })
        .where(eq(schema.vacancy.id, s.vacancyId));
      await succeed(
        args,
        s,
        actorOf(args, s, operation),
        operation,
        OPERATIONS[operation].body(args),
      );
    });
  });

  it.each(EVERY)('%s is refused on a cancelled vacancy', async (operation) => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await pending(args, s, OPERATIONS[operation].pending);
      const closedAt = args.ctx.clock.now();
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'CANCELLED', closedAt, cancelledAt: closedAt })
        .where(eq(schema.vacancy.id, s.vacancyId));
      await refused(
        args,
        s,
        actorOf(args, s, operation),
        operation,
        OPERATIONS[operation].body(args),
        409,
        'VACANCY_NOT_OPEN',
      );
    });
  });

  it('replays one request for a repeated key and refuses a stale version', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const call = send(args, s.teamLead.identity, 'reschedule-request');
      const key = randomUUID();
      const input = {
        expectedVersion: 1,
        ...OPERATIONS['reschedule-request'].body(args),
      };
      expect((await call(s.application.id, input, key)).status).toBe(200);
      expect((await call(s.application.id, input, key)).status).toBe(200);
      expect(await requestsOf(args, s)).toHaveLength(1);
      const stale = await call(s.application.id, input);
      expect((await problem(stale)).code).toBe('STALE_STATE');
    });
  });

  it('puts no recipient id, link or comment into a response, the history, the card audit or the change rows', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const proposal = OPERATIONS['reschedule-request'].body(args);
      await succeed(
        args,
        s,
        s.teamLead.identity,
        'reschedule-request',
        proposal,
      );
      await succeed(args, s, args.identity, 'reschedule-counter', proposal);
      const response = await succeed(
        args,
        s,
        s.teamLead.identity,
        'reschedule-request',
        proposal,
      );
      const headContext = serviceContext(
        args,
        s.head.id,
        'HEAD_RECRUITER',
        s.verticalId,
      );
      const history = await getCandidateHistory(headContext, s.candidateId, {
        filter: 'all',
      });
      const card = await getCandidateCard(headContext, s.candidateId);
      const surfaces = [
        await response.text(),
        JSON.stringify(history),
        JSON.stringify(await auditsOf(args, s.application.id), bigints),
        JSON.stringify(
          await args.ctx.db.select().from(schema.changeFeed),
          bigints,
        ),
      ];
      expect(history.items.map((item) => item.type)).toContain(
        'interview.reschedule_escalated',
      );
      for (const surface of surfaces) {
        expect(surface).not.toContain('recipientUserIds');
        expect(surface).not.toContain('meet.google.com');
        expect(surface).not.toContain(COMMENT);
      }
      expect(JSON.stringify(history)).not.toContain(s.head.id);
      expect(JSON.stringify(card)).not.toContain('recipientUserIds');
    });
  });
});

const bigints = (_key: string, value: unknown) =>
  typeof value === 'bigint' ? value.toString() : value;
