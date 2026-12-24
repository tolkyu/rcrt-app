import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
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
  interviewPassSchema,
  interviewRejectSchema,
} from '../../lib/schemas/interview';
import { buildAuthContext } from '../../server/authz/context';
import type { RoleCode, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listBoardColumn } from '../../server/services/application-board';
import {
  passTlInterview,
  rejectTlInterview,
} from '../../server/services/application-interview-result';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { listRejectionReasons } from '../../server/services/rejection-reasons';
import { listMyTasks } from '../../server/services/tasks';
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
  closeRoutes,
  closeScenario,
  eventsOf,
  interviewsOf,
  MEET,
  recounted,
  serialized,
  stored,
  type ScenarioOptions,
} from '../support/close-world';
import { decisionRoutes } from '../support/decision-world';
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

const RELEASED = ['TL_INTERVIEW_PASS', 'TL_INTERVIEW_REJECT'];

function release() {
  const lists = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];
  beforeAll(() => {
    for (const list of lists) list.push(...RELEASED);
  });
  afterAll(() => {
    for (const list of lists)
      list.splice(list.indexOf(RELEASED[0]!), RELEASED.length);
  });
}

function resultRoutes(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const common = {
    method: 'POST',
    permission: 'application.read',
    idempotent: true,
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  } as const;
  const pass = defineRoute(
    {
      ...common,
      path: '/applications/{applicationId}/interview-pass',
      operationId: 'passTlInterview',
      requireGrant: 'application.move.polygraph',
      summary: 'Pass',
      body: interviewPassSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      passTlInterview(ctx, params.applicationId, body, idempotencyKey),
  );
  const reject = defineRoute(
    {
      ...common,
      path: '/applications/{applicationId}/interview-reject',
      operationId: 'rejectTlInterview',
      requireGrant: 'application.interview.reject',
      summary: 'Reject',
      body: interviewRejectSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      rejectTlInterview(ctx, params.applicationId, body, idempotencyKey),
  );
  const send =
    (handler: typeof pass | typeof reject, action: string) =>
    (applicationId: string, body: unknown, key: string = randomUUID()) =>
      handler(
        new Request(
          `${TEST_APP_URL}/api/v1/applications/${applicationId}/${action}`,
          {
            method: 'POST',
            headers: {
              origin: TEST_APP_URL,
              'content-type': 'application/json',
              'x-csrf-protection': '1',
              'idempotency-key': key,
            },
            body: JSON.stringify(body),
          },
        ),
        { params: Promise.resolve({ applicationId }) },
      );
  return {
    pass: send(pass, 'interview-pass'),
    reject: send(reject, 'interview-reject'),
  };
}

const FEEDBACK = 'Слабке розуміння воронки та метрик';
const passBody = { expectedVersion: 1, feedback: FEEDBACK };
const rejectBody = {
  expectedVersion: 1,
  reasonCode: 'SALARY_MISMATCH',
  feedback: FEEDBACK,
};
const BODIES = { pass: passBody, reject: rejectBody } as const;
const BOTH = ['pass', 'reject'] as const;

interface Setup extends ScenarioOptions {
  readonly startsInMs?: number;
  readonly pending?: boolean;
}

async function scenario(args: Args, options: Setup = {}) {
  const s = await closeScenario(args, {
    stage: 'SUBMITTED_TO_TL',
    ...options,
  });
  const id = s.application.id;
  await args.ctx.db
    .update(schema.application)
    .set({ stage: 'TL_INTERVIEW', maxStageReached: 4 })
    .where(eq(schema.application.id, id));
  const [row] = await args.ctx.db
    .insert(schema.interview)
    .values({
      applicationId: id,
      kind: 'TL_INTERVIEW',
      status: options.pending ? 'RESCHEDULE_PENDING' : 'SCHEDULED',
      meetUrl: MEET,
      scheduledAt: new Date(
        args.ctx.clock.now().getTime() + (options.startsInMs ?? -3_600_000),
      ),
      interviewerId: s.teamLead.id,
      createdBy: args.user.id,
    })
    .returning({ id: schema.interview.id });
  if (options.pending)
    await args.ctx.db.insert(schema.rescheduleRequest).values({
      interviewId: row!.id,
      applicationId: id,
      requestedBy: s.teamLead.id,
      slots: [{ startsAt: '2027-11-25T10:00:00.000Z' }],
    });
  await recountStageCounts(args.ctx.db);
  return { ...s, id, interviewId: row!.id };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

async function people(args: Args, s: Scenario) {
  const user = (
    ...role: Parameters<typeof addUser> extends [unknown, ...infer R]
      ? R
      : never
  ) => addUser(args, ...role);
  return {
    admin: (await user('ADMIN', null, { aal: 'aal2' })).identity,
    head: s.head.identity,
    owner: args.identity,
    teamLead: s.teamLead.identity,
    sourcer: s.colleague.identity,
    otherTeamLead: (await user('TEAM_LEAD', s.verticalId)).identity,
    hr: (await user('HR', s.verticalId, { aal: 'aal2' })).identity,
    headHr: (await user('HEAD_HR', s.verticalId, { aal: 'aal2' })).identity,
    finance: (await user('FINANCE', null, { aal: 'aal2' })).identity,
    otherVertical: (await user('HEAD_RECRUITER', await addVertical(args)))
      .identity,
  };
}

const WRITERS = ['admin', 'head', 'owner', 'teamLead'] as const;
const REFUSED = {
  sourcer: 403,
  hr: 403,
  headHr: 403,
  otherTeamLead: 404,
  finance: 404,
  otherVertical: 404,
} as const;

const resultRecipients = (
  args: Args,
  s: Scenario,
  actor: (typeof WRITERS)[number],
) => {
  const ids = [
    ...(actor === 'owner' ? [] : [s.ownerId]),
    ...(actor === 'teamLead' ? [] : [s.teamLead.id]),
  ].sort();
  return ids.length > 0 ? ids : undefined;
};

const hrOf = async (args: Args, s: Scenario) =>
  (
    await args.ctx.db
      .select({ userId: schema.userRole.userId })
      .from(schema.userRole)
      .where(
        and(
          eq(schema.userRole.verticalId, s.verticalId),
          inArray(schema.userRole.role, ['HR', 'HEAD_HR']),
        ),
      )
  ).map((row) => row.userId);

const tlInterview = async (args: Args, id: string) =>
  (await interviewsOf(args, id)).find((row) => row.kind === 'TL_INTERVIEW')!;

const requestsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.rescheduleRequest)
    .where(eq(schema.rescheduleRequest.applicationId, id));

const untouched = async (args: Args, id: string) => {
  expect(await stored(args, id)).toMatchObject({
    stage: 'TL_INTERVIEW',
    version: 1,
  });
  expect(await eventsOf(args, id)).toHaveLength(0);
  expect(await tlInterview(args, id)).toMatchObject({
    result: null,
    completedAt: null,
  });
};

const piiOf = async (args: Args, id: string) => {
  const events = await eventsOf(args, id);
  const rows = await args.ctx.db
    .select()
    .from(schema.entityEventPii)
    .where(
      inArray(
        schema.entityEventPii.eventId,
        events.map((event) => event.id),
      ),
    );
  return new Map(
    events.map((event) => [
      event.type,
      rows.find((row) => row.eventId === event.id)?.data ?? null,
    ]),
  );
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

describe('record the interview result before its dialog exists [ADR-025 §14.1]', () => {
  it.each(BOTH)(
    'refuses every writer of «%s» as a held action and every other role by right',
    async (action) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const who = await people(args, s);
        for (const name of WRITERS) {
          const response = await resultRoutes(args, who[name])[action](
            s.id,
            BODIES[action],
          );
          expect(response.status, name).toBe(409);
          expect((await problem(response)).code).toBe('INVALID_TRANSITION');
        }
        for (const [name, status] of Object.entries(REFUSED))
          expect(
            (
              await resultRoutes(args, who[name as keyof typeof REFUSED])[
                action
              ](s.id, BODIES[action])
            ).status,
            name,
          ).toBe(status);
        await untouched(args, s.id);
      });
    },
  );
});

describe('record the interview result once released [PIPE-07, PIPE-09]', () => {
  release();

  it.each(WRITERS)(
    'lets %s pass the candidate to polygraph and records who did it',
    async (name) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const who = await people(args, s);
        const response = await resultRoutes(args, who[name]).pass(
          s.id,
          passBody,
        );
        expect(response.status).toBe(200);
        const row = await stored(args, s.id);
        expect(row).toMatchObject({
          stage: 'POLYGRAPH',
          version: 2,
          maxStageReached: 5,
          tlDecision: 'ACCEPTED',
          tlDecidedBy: s.teamLead.id,
        });
        const onBehalf = name !== 'teamLead';
        const held = await tlInterview(args, s.id);
        expect(held).toMatchObject({
          status: 'COMPLETED',
          result: 'PASS',
          resultRecordedFor: s.teamLead.id,
          completedAt: row.stageEnteredAt,
        });
        expect(held.resultRecordedBy === s.teamLead.id).toBe(!onBehalf);
        const events = await eventsOf(args, s.id);
        expect(events.map((event) => [event.type, event.payload])).toEqual([
          [
            'application.stage_changed',
            {
              v: 1,
              from: 'TL_INTERVIEW',
              to: 'POLYGRAPH',
              via: 'TL_INTERVIEW_PASS',
              onBehalf,
              recipientUserIds: [
                ...(resultRecipients(args, s, name) ?? []),
                ...(await hrOf(args, s)),
              ].sort(),
            },
          ],
          [
            'interview.result_recorded',
            { v: 1, interviewId: s.interviewId, result: 'PASS', onBehalf },
          ],
        ]);
        expect(serialized(events)).not.toContain(FEEDBACK);
        expect(
          (await piiOf(args, s.id)).get('interview.result_recorded'),
        ).toEqual({ feedback: FEEDBACK });
        const audits = await auditsOf(args, s.id);
        expect(audits).toHaveLength(1);
        expect(serialized(audits)).not.toContain(FEEDBACK);
        expect(
          await args.ctx.db
            .select()
            .from(schema.changeFeed)
            .where(eq(schema.changeFeed.entityId, s.id)),
        ).toHaveLength(1);
        expect(await recounted(args, s.vacancyId)).toEqual({ POLYGRAPH: 1 });
      });
    },
  );

  it.each(WRITERS)(
    'lets %s record «Not pass» as a Team Lead rejection with the 5 second window',
    async (name) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const who = await people(args, s);
        const response = await resultRoutes(args, who[name]).reject(
          s.id,
          rejectBody,
        );
        expect(response.status).toBe(200);
        const row = await stored(args, s.id);
        const onBehalf = name !== 'teamLead';
        expect(row).toMatchObject({
          stage: 'REJECTED',
          version: 2,
          maxStageReached: 4,
          closedFromStage: 'TL_INTERVIEW',
          closedReasonCode: 'SALARY_MISMATCH',
          tlDecidedBy: s.teamLead.id,
          tlDecidedAt: new Date('2026-11-15T12:00:00Z'),
          tlRejectedAt: row.closedAt,
          handoverDueAt: new Date(row.closedAt!.getTime() + 5000),
          handoverAt: null,
        });
        expect(await tlInterview(args, s.id)).toMatchObject({
          status: 'COMPLETED',
          result: 'REJECT',
          resultRecordedFor: s.teamLead.id,
          completedAt: row.closedAt,
        });
        const events = await eventsOf(args, s.id);
        expect(events.map((event) => [event.type, event.payload])).toEqual([
          [
            'application.stage_changed',
            {
              v: 1,
              from: 'TL_INTERVIEW',
              to: 'REJECTED',
              via: 'TL_INTERVIEW_REJECT',
              reasonCode: 'SALARY_MISMATCH',
              teamLeadId: s.teamLead.id,
              onBehalf,
              ...(resultRecipients(args, s, name)
                ? { recipientUserIds: resultRecipients(args, s, name) }
                : {}),
            },
          ],
          [
            'interview.result_recorded',
            { v: 1, interviewId: s.interviewId, result: 'REJECT', onBehalf },
          ],
        ]);
        const pii = await piiOf(args, s.id);
        expect(pii.get('application.stage_changed')).toEqual({
          comment: FEEDBACK,
        });
        expect(pii.get('interview.result_recorded')).toEqual({
          feedback: FEEDBACK,
        });
        expect(serialized(await auditsOf(args, s.id))).not.toContain(FEEDBACK);
        expect(await recounted(args, s.vacancyId)).toEqual({ REJECTED: 1 });
      });
    },
  );

  it.each(BOTH)(
    '«%s» closes an open reschedule request with its history row',
    async (action) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, { pending: true });
        const response = await resultRoutes(args, s.head.identity)[action](
          s.id,
          BODIES[action],
        );
        expect(response.status).toBe(200);
        const [request] = await requestsOf(args, s.id);
        expect(request).toMatchObject({
          status: 'CANCELLED',
          closedReason: 'CLOSED',
        });
        const events = await eventsOf(args, s.id);
        expect(events.map((event) => event.type)).toEqual([
          'application.stage_changed',
          'interview.reschedule_answered',
          'interview.result_recorded',
        ]);
        expect(events[1]!.payload).toEqual({
          v: 1,
          interviewId: s.interviewId,
          requestId: request!.id,
          outcome: 'CLOSED_BY_RESULT',
        });
        const history = await getCandidateHistory(
          serviceContext(args, s.head.id, 'HEAD_RECRUITER', s.verticalId),
          s.candidateId,
          { filter: 'all' },
        );
        expect(history.items.map((item) => item.type)).toContain(
          'interview.reschedule_answered',
        );
      });
    },
  );

  it.each(BOTH)(
    'answers 409 INTERVIEW_NOT_HELD to «%s» before the start',
    async (action) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, { startsInMs: 60_000 });
        const response = await resultRoutes(args, s.teamLead.identity)[action](
          s.id,
          BODIES[action],
        );
        expect(response.status).toBe(409);
        expect((await problem(response)).code).toBe('INTERVIEW_NOT_HELD');
        await untouched(args, s.id);
      });
    },
  );

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ] as const)(
    'on a %s vacancy refuses «Pass» with %s and still records «Not pass»',
    async (status, code) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        await args.ctx.db
          .update(schema.vacancy)
          .set({
            status,
            closedAt: status === 'ON_HOLD' ? null : args.ctx.clock.now(),
            cancelledAt: status === 'CANCELLED' ? args.ctx.clock.now() : null,
          })
          .where(eq(schema.vacancy.id, s.vacancyId));
        const routes = resultRoutes(args, s.teamLead.identity);
        const passed = await routes.pass(s.id, passBody);
        expect(passed.status).toBe(409);
        expect((await problem(passed)).code).toBe(code);
        await untouched(args, s.id);
        expect((await routes.reject(s.id, rejectBody)).status).toBe(200);
      });
    },
  );

  it('validates feedback and the reason', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const routes = resultRoutes(args, s.teamLead.identity);
      for (const feedback of ['коротко', 'а'.repeat(2001), undefined]) {
        expect(
          (await routes.pass(s.id, { expectedVersion: 1, feedback })).status,
        ).toBe(400);
        expect(
          (await routes.reject(s.id, { ...rejectBody, feedback })).status,
        ).toBe(400);
      }
      expect(
        (await routes.reject(s.id, { ...rejectBody, reasonCode: 'DUPLICATE' }))
          .status,
      ).toBe(400);
      await untouched(args, s.id);
    });
  });

  it('replays the same Idempotency-Key without a second write', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const routes = resultRoutes(args, s.teamLead.identity);
      const key = randomUUID();
      const first = await routes.pass(s.id, passBody, key);
      const second = await routes.pass(s.id, passBody, key);
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.id)).toHaveLength(2);
    });
  });

  it('accepts a result on behalf of a deactivated Team Lead, as a Team Lead decision does', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await args.ctx.db
        .update(schema.appUser)
        .set({ isActive: false, deactivatedAt: args.ctx.clock.now() })
        .where(eq(schema.appUser.id, s.teamLead.id));
      const response = await resultRoutes(args, s.head.identity).pass(
        s.id,
        passBody,
      );
      expect(response.status).toBe(200);
    });
  });

  it.each(['teamLead', 'owner'] as const)(
    'lets %s undo the own «Not pass» and reopens the interview',
    async (name) => {
      await fixture.run(async (args) => {
        const s = await scenario(args, { pending: true });
        const who = await people(args, s);
        expect(
          (await resultRoutes(args, who[name]).reject(s.id, rejectBody)).status,
        ).toBe(200);
        const undone = await decisionRoutes(args, who[name]).undo(s.id, {
          expectedVersion: 2,
        });
        expect(undone.status).toBe(200);
        expect(await stored(args, s.id)).toMatchObject({
          stage: 'TL_INTERVIEW',
          tlDecision: 'ACCEPTED',
          tlDecidedBy: s.teamLead.id,
          tlRejectedAt: null,
          handoverDueAt: null,
        });
        expect(await tlInterview(args, s.id)).toMatchObject({
          status: 'SCHEDULED',
          result: null,
          resultRecordedBy: null,
          resultRecordedFor: null,
          completedAt: null,
          scheduleRevision: 2,
        });
        expect((await requestsOf(args, s.id))[0]!.status).toBe('CANCELLED');
        await recounted(args, s.vacancyId);
      });
    },
  );

  it('completes the hand-over of a «Not pass» once the window is over', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const routes = resultRoutes(args, s.teamLead.identity);
      expect((await routes.reject(s.id, rejectBody)).status).toBe(200);
      await args.ctx.db
        .update(schema.application)
        .set({ handoverDueAt: new Date(args.ctx.clock.now().getTime() - 1) })
        .where(eq(schema.application.id, s.id));
      expect(
        (await decisionRoutes(args, s.teamLead.identity).handover(s.id)).status,
      ).toBe(200);
      expect((await stored(args, s.id)).handoverAt).not.toBeNull();
    });
  });

  it('lists the three interview reasons only for those who may record «Not pass»', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const list = (userId: string, role: RoleCode) =>
        listRejectionReasons(serviceContext(args, userId, role, s.verticalId), {
          audience: 'TL_INTERVIEW',
        });
      for (const [userId, role] of [
        [s.teamLead.id, 'TEAM_LEAD'],
        [s.ownerId, 'RECRUITER'],
      ] as const)
        expect((await list(userId, role)).items.map((i) => i.code)).toEqual([
          'TL_INTERVIEW_FAILED',
          'SALARY_MISMATCH',
          'OTHER',
        ]);
      await expect(list(s.head.id, 'HR')).rejects.toMatchObject({
        status: 403,
      });
    });
  });

  it('shows the Team Lead the reason of a «Not pass» recorded on his behalf and nothing to the next one [STORY-HIST-01-1, D188]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const next = await addUser(args, 'TEAM_LEAD', s.verticalId);
      const historyOf = async (userId: string) =>
        serialized(
          await getCandidateHistory(
            serviceContext(args, userId, 'TEAM_LEAD', s.verticalId),
            s.candidateId,
            { filter: 'all' },
          ),
        );
      expect(
        (await resultRoutes(args, s.head.identity).reject(s.id, rejectBody))
          .status,
      ).toBe(200);
      const own = await historyOf(s.teamLead.id);
      expect(own).toContain('SALARY_MISMATCH');
      expect(own).not.toContain('teamLeadId');
      expect(own).not.toContain(FEEDBACK);
      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: next.id })
        .where(eq(schema.application.id, s.id));
      const theirs = await historyOf(next.id);
      expect(theirs).toContain('TL_INTERVIEW_REJECT');
      expect(theirs).not.toContain('SALARY_MISMATCH');
    });
  });

  it('gives the interview undone after a Team Lead change to the current Team Lead [D189]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const next = await addUser(args, 'TEAM_LEAD', s.verticalId);
      expect(
        (await resultRoutes(args, s.head.identity).reject(s.id, rejectBody))
          .status,
      ).toBe(200);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: next.id })
        .where(eq(schema.vacancy.id, s.vacancyId));
      expect(
        (
          await decisionRoutes(args, s.head.identity).undo(s.id, {
            expectedVersion: 2,
            comment: 'Помилка',
          })
        ).status,
      ).toBe(200);
      expect((await stored(args, s.id)).teamLeadId).toBe(next.id);
      expect(await tlInterview(args, s.id)).toMatchObject({
        status: 'SCHEDULED',
        interviewerId: next.id,
        resultRecordedFor: null,
      });
    });
  });

  it('never shows the next Team Lead the reason or the feedback [D188]', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const next = await addUser(args, 'TEAM_LEAD', s.verticalId);
      const nextContext = serviceContext(
        args,
        next.id,
        'TEAM_LEAD',
        s.verticalId,
      );
      const views = async () => {
        const stage = (await stored(args, s.id)).stage;
        return serialized([
          await getCandidateCard(nextContext, s.candidateId),
          await getCandidateHistory(nextContext, s.candidateId, {
            filter: 'all',
          }),
          await listMyTasks(nextContext),
          stage === 'TL_INTERVIEW'
            ? await listBoardColumn(nextContext, stage, {
                verticalId: s.verticalId,
                mine: false,
              })
            : null,
        ]);
      };
      const assign = (teamLeadId: string) =>
        args.ctx.db
          .update(schema.application)
          .set({ teamLeadId })
          .where(eq(schema.application.id, s.id));
      const hidden = async () => {
        const seen = await views();
        expect(seen).toContain(s.id);
        expect(seen).not.toContain(FEEDBACK);
        expect(seen).not.toContain('SALARY_MISMATCH');
        expect(seen).not.toContain('Невідповідність');
      };

      const routes = resultRoutes(args, s.teamLead.identity);
      expect((await routes.reject(s.id, rejectBody)).status).toBe(200);
      const own = await getCandidateHistory(
        serviceContext(args, s.teamLead.id, 'TEAM_LEAD', s.verticalId),
        s.candidateId,
        { filter: 'all' },
      );
      expect(serialized(own)).toContain('SALARY_MISMATCH');
      await assign(next.id);
      await hidden();
      await assign(s.teamLead.id);
      expect(
        (
          await decisionRoutes(args, s.head.identity).undo(s.id, {
            expectedVersion: 2,
            comment: 'Помилка',
          })
        ).status,
      ).toBe(200);
      await assign(next.id);
      await hidden();
      expect(
        (
          await closeRoutes(args, s.head.identity).moveBack(s.id, {
            expectedVersion: 3,
            comment: 'Помилка',
          })
        ).status,
      ).toBe(200);
      await hidden();
    });
  });
});

describe('addressees of an interview result [STORY-PIPE-08-1, D93]', () => {
  release();

  const recipientsAfter = async (
    args: Args,
    s: Scenario,
    identity: Identity,
    action: (typeof BOTH)[number],
  ) => {
    expect(
      (await resultRoutes(args, identity)[action](s.id, BODIES[action])).status,
    ).toBe(200);
    const [changed, recorded] = await eventsOf(args, s.id);
    expect(recorded!.payload).not.toHaveProperty('recipientUserIds');
    return (changed!.payload as { recipientUserIds?: string[] })
      .recipientUserIds;
  };

  const hrPeople = async (args: Args, s: Scenario) => {
    const user = (role: 'HR' | 'HEAD_HR', verticalId: string) =>
      addUser(args, role, verticalId, { aal: 'aal2' });
    const hr = await user('HR', s.verticalId);
    const headHr = await user('HEAD_HR', s.verticalId);
    const elsewhere = await user('HR', await addVertical(args));
    const gone = await user('HR', s.verticalId);
    await args.ctx.db
      .update(schema.appUser)
      .set({ isActive: false, deactivatedAt: args.ctx.clock.now() })
      .where(eq(schema.appUser.id, gone.id));
    return { hr, headHr, elsewhere, gone };
  };

  it('names the owner, the Team Lead on behalf and the active HR of the vertical on a pass, never the actor', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const { hr, headHr } = await hrPeople(args, s);
      expect(await recipientsAfter(args, s, s.head.identity, 'pass')).toEqual(
        [s.ownerId, s.teamLead.id, hr.id, headHr.id].sort(),
      );
    });
  });

  it('leaves out a recording user who is also HR of the vertical', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await args.ctx.db
        .insert(schema.userRole)
        .values({ userId: s.head.id, role: 'HR', verticalId: s.verticalId });
      expect(await recipientsAfter(args, s, s.head.identity, 'pass')).toEqual(
        [s.ownerId, s.teamLead.id].sort(),
      );
    });
  });

  it('does not name HR on a «Not pass», which they cannot read', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await hrPeople(args, s);
      expect(await recipientsAfter(args, s, s.head.identity, 'reject')).toEqual(
        [s.ownerId, s.teamLead.id].sort(),
      );
    });
  });

  it.each(BOTH)(
    'does not name the Team Lead who records «%s» themselves',
    async (action) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        expect(
          await recipientsAfter(args, s, s.teamLead.identity, action),
        ).toEqual([s.ownerId]);
      });
    },
  );
});
