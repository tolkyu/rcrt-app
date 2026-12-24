import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APPLICATION_ACTIONS,
  BOARD_ACTIONS,
} from '../../lib/application-actions';
import {
  applicationIdParamsSchema,
  applicationSchema,
} from '../../lib/schemas/application';
import { scheduleTlInterviewSchema } from '../../lib/schemas/interview';
import { buildAuthContext } from '../../server/authz/context';
import type { RoleCode, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { listBoardColumn } from '../../server/services/application-board';
import { scheduleTlInterview } from '../../server/services/application-interview-schedule';
import { getCandidateCard } from '../../server/services/candidate-card';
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
  placeApplication,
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

function release() {
  const lists = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];
  beforeAll(() => {
    for (const list of lists) list.push('SCHEDULE_TL_INTERVIEW');
  });
  afterAll(() => {
    for (const list of lists)
      list.splice(list.indexOf('SCHEDULE_TL_INTERVIEW'), 1);
  });
}

function scheduleRoute(args: Args, identity: Identity) {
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
      path: '/applications/{applicationId}/schedule-tl-interview',
      operationId: 'scheduleTlInterview',
      permission: 'application.read',
      requireGrant: 'application.move.tl_interview',
      idempotent: true,
      summary: 'Schedule',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body: scheduleTlInterviewSchema,
      response: applicationSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      scheduleTlInterview(ctx, params.applicationId, body, idempotencyKey),
  );
  return (applicationId: string, body: unknown, key: string = randomUUID()) =>
    route(
      new Request(
        `${TEST_APP_URL}/api/v1/applications/${applicationId}/schedule-tl-interview`,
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
}

const WHEN = '2027-03-01T12:00:00+02:00';
const request = (over: Record<string, unknown> = {}) => ({
  expectedVersion: 1,
  scheduledAt: WHEN,
  meetUrl: MEET,
  ...over,
});

const scenario = (args: Args, options: ScenarioOptions = {}) =>
  closeScenario(args, { stage: 'SUBMITTED_TO_TL', ...options });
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
    sourcer: s.colleague.identity,
    teamLead: s.teamLead.identity,
    hr: (await user('HR', s.verticalId, { aal: 'aal2' })).identity,
    headHr: (await user('HEAD_HR', s.verticalId, { aal: 'aal2' })).identity,
    finance: (await user('FINANCE', null, { aal: 'aal2' })).identity,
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

const untouched = async (args: Args, id: string) => {
  expect(await stored(args, id)).toMatchObject({
    stage: 'SUBMITTED_TO_TL',
    version: 1,
  });
  expect(await eventsOf(args, id)).toHaveLength(0);
  expect(
    (await interviewsOf(args, id)).filter((row) => row.kind !== 'SCREENING'),
  ).toHaveLength(0);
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

async function offered(
  args: Args,
  s: Scenario,
  userId: string,
  role: RoleCode,
) {
  const ctx = serviceContext(args, userId, role, s.verticalId);
  const card = await getCandidateCard(ctx, s.candidateId);
  const column = await listBoardColumn(ctx, 'SUBMITTED_TO_TL', {
    verticalId: s.verticalId,
    mine: false,
  });
  const names = (items: readonly { action: string }[]) =>
    items.map((item) => item.action).includes('SCHEDULE_TL_INTERVIEW');
  return {
    card: names(card.applications[0]!.actions),
    board: names(
      column.items.find((item) => item.id === s.application.id)!.actions,
    ),
  };
}

describe('schedule the Team Lead interview before its dialog exists [ADR-025 §14.1]', () => {
  it('refuses every writer as a held action and offers nothing', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const who = await people(args, s);
      for (const name of ['admin', 'head', 'owner'] as const) {
        const response = await scheduleRoute(args, who[name])(
          s.application.id,
          request(),
        );
        expect(response.status, name).toBe(409);
        expect((await problem(response)).code).toBe('INVALID_TRANSITION');
      }
      for (const [name, status] of Object.entries(REFUSED))
        expect(
          (
            await scheduleRoute(args, who[name as keyof typeof REFUSED])(
              s.application.id,
              request(),
            )
          ).status,
          name,
        ).toBe(status);
      await untouched(args, s.application.id);
      expect(await offered(args, s, s.head.id, 'HEAD_RECRUITER')).toEqual({
        card: false,
        board: false,
      });
    });
  });
});

describe('schedule the Team Lead interview once released [PIPE-08, RESCH-01]', () => {
  release();

  it.each(['admin', 'head', 'owner'] as const)(
    'lets %s schedule and writes the interview, events, audit, counters and change feed',
    async (name) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const who = await people(args, s);
        const response = await scheduleRoute(args, who[name])(
          s.application.id,
          request(),
        );
        expect(response.status).toBe(200);
        expect(await stored(args, s.application.id)).toMatchObject({
          stage: 'TL_INTERVIEW',
          version: 2,
          maxStageReached: 4,
          tlDecision: 'ACCEPTED',
          teamLeadId: s.teamLead.id,
        });
        const row = (await interviewsOf(args, s.application.id)).find(
          (item) => item.kind === 'TL_INTERVIEW',
        );
        expect(row).toMatchObject({
          status: 'SCHEDULED',
          scheduledAt: new Date('2027-03-01T10:00:00Z'),
          durationMinutes: 45,
          meetUrl: MEET,
          interviewerId: s.teamLead.id,
          scheduleRevision: 1,
        });
        const events = await eventsOf(args, s.application.id);
        expect(events.map((event) => [event.type, event.payload])).toEqual([
          [
            'application.stage_changed',
            {
              v: 1,
              from: 'SUBMITTED_TO_TL',
              to: 'TL_INTERVIEW',
              via: 'SCHEDULE_TL_INTERVIEW',
              recipientUserIds: [s.teamLead.id],
            },
          ],
          [
            'interview.scheduled',
            {
              v: 1,
              kind: 'TL_INTERVIEW',
              interviewId: row!.id,
              scheduledAt: '2027-03-01T10:00:00.000Z',
            },
          ],
        ]);
        expect(await auditsOf(args, s.application.id)).toHaveLength(1);
        expect(
          await args.ctx.db
            .select()
            .from(schema.changeFeed)
            .where(eq(schema.changeFeed.entityId, s.application.id)),
        ).toHaveLength(1);
        expect(
          await args.ctx.db.select().from(schema.notificationDelivery),
        ).toMatchObject([
          {
            type: 'TL_INVITE',
            status: 'MANUAL_REQUIRED',
            applicationId: s.application.id,
          },
        ]);
        expect(await recounted(args, s.vacancyId)).toEqual({
          TL_INTERVIEW: 1,
        });
      });
    },
  );

  it('refuses everyone without the right on this application', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const who = await people(args, s);
      for (const [name, status] of Object.entries(REFUSED))
        expect(
          (
            await scheduleRoute(args, who[name as keyof typeof REFUSED])(
              s.application.id,
              request(),
            )
          ).status,
          name,
        ).toBe(status);
      await untouched(args, s.application.id);
    });
  });

  it.each(['HR', 'HEAD_HR'] as const)(
    'refuses %s plus Recruiter who only sourced the application',
    async (role) => {
      await fixture.run(async (args) => {
        const s = await scenario(args);
        const both = await addUser(args, role, s.verticalId, { aal: 'aal2' });
        await args.ctx.db.insert(schema.userRole).values({
          userId: both.id,
          role: 'RECRUITER',
          verticalId: s.verticalId,
        });
        const sourced = await placeApplication(
          args,
          { ...s, sourcerId: both.id },
          'SUBMITTED_TO_TL',
        );
        const response = await scheduleRoute(args, both.identity)(
          sourced.application.id,
          request(),
        );
        expect(response.status).toBe(403);
        expect(await stored(args, sourced.application.id)).toMatchObject({
          stage: 'SUBMITTED_TO_TL',
          version: 1,
        });
      });
    },
  );

  it.each([
    ['2027-03-28T02:59:00+02:00', '2027-03-28T00:59:00.000Z'],
    ['2027-03-28T04:00:00+03:00', '2027-03-28T01:00:00.000Z'],
    ['2027-10-31T03:30:00+03:00', '2027-10-31T00:30:00.000Z'],
    ['2027-10-31T03:30:00+02:00', '2027-10-31T01:30:00.000Z'],
  ])('keeps the instant of %s across a Kyiv clock change', async (at, utc) => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const response = await scheduleRoute(args, s.head.identity)(
        s.application.id,
        request({ scheduledAt: at }),
      );
      expect(response.status).toBe(200);
      const row = (await interviewsOf(args, s.application.id)).find(
        (item) => item.kind === 'TL_INTERVIEW',
      );
      expect(row!.scheduledAt.toISOString()).toBe(utc);
    });
  });

  it.each([5, 480])('accepts a duration of %s minutes', async (minutes) => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const response = await scheduleRoute(args, s.head.identity)(
        s.application.id,
        request({ durationMinutes: minutes }),
      );
      expect(response.status).toBe(200);
    });
  });

  it('refuses a bad body and a time that is not in the future', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const send = scheduleRoute(args, s.head.identity);
      for (const over of [
        { durationMinutes: 4 },
        { durationMinutes: 481 },
        { durationMinutes: 45.5 },
        { meetUrl: undefined },
        { meetUrl: 'https://example.com/abc' },
        { scheduledAt: '2027-03-01T12:00:00' },
        { scheduledAt: undefined },
        { stage: 'TL_INTERVIEW' },
      ])
        expect(
          (await send(s.application.id, request(over))).status,
          JSON.stringify(over),
        ).toBe(400);
      for (const offset of [0, -60_000]) {
        const response = await send(
          s.application.id,
          request({
            scheduledAt: new Date(
              args.ctx.clock.now().getTime() + offset,
            ).toISOString(),
          }),
        );
        expect(response.status).toBe(400);
        expect((await problem(response)).errors).toEqual([
          { path: 'body.scheduledAt', code: 'time_in_past' },
        ]);
      }
      await untouched(args, s.application.id);
    });
  });

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ] as const)('refuses a %s vacancy with %s', async (status, code) => {
    await fixture.run(async (args) => {
      const s = await scenario(args, { vacancy: { status } });
      const response = await scheduleRoute(args, s.head.identity)(
        s.application.id,
        request(),
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe(code);
      await untouched(args, s.application.id);
    });
  });

  it('needs the Team Lead accept and the current version', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const send = scheduleRoute(args, s.head.identity);
      const stale = await send(
        s.application.id,
        request({ expectedVersion: 7 }),
      );
      expect((await problem(stale)).code).toBe('STALE_STATE');
      await args.ctx.db
        .update(schema.application)
        .set({ tlDecision: 'PENDING', tlDecidedAt: null, tlDecidedBy: null })
        .where(eq(schema.application.id, s.application.id));
      const pending = await send(s.application.id, request());
      expect((await problem(pending)).code).toBe('TL_NOT_ACCEPTED');
      await untouched(args, s.application.id);
    });
  });

  it('replays one key once and refuses the key with another body', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const send = scheduleRoute(args, s.head.identity);
      const key = randomUUID();
      const first = await send(s.application.id, request(), key);
      const second = await send(s.application.id, request(), key);
      expect(await second.json()).toEqual(await first.json());
      const other = await send(
        s.application.id,
        request({ durationMinutes: 60 }),
        key,
      );
      expect((await problem(other)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(
        (await interviewsOf(args, s.application.id)).filter(
          (row) => row.kind === 'TL_INTERVIEW',
        ),
      ).toHaveLength(1);
    });
  });

  it('limits the writes of one user', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const send = scheduleRoute(args, s.head.identity);
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 31; attempt++)
        statuses.push(
          (await send(s.application.id, request({ expectedVersion: 7 })))
            .status,
        );
      expect(statuses.slice(0, 30)).toEqual(Array(30).fill(409));
      expect(statuses[30]).toBe(429);
    });
  });

  it('offers the action on card and board to the writers of an accepted application only', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const yes = { card: true, board: true };
      const no = { card: false, board: false };
      expect(await offered(args, s, s.head.id, 'HEAD_RECRUITER')).toEqual(yes);
      expect(await offered(args, s, args.user.id, 'RECRUITER')).toEqual(yes);
      expect(await offered(args, s, s.colleague.id, 'RECRUITER')).toEqual(no);
      expect(await offered(args, s, s.teamLead.id, 'TEAM_LEAD')).toEqual(no);
      await args.ctx.db
        .update(schema.application)
        .set({ tlDecision: 'PENDING', tlDecidedAt: null, tlDecidedBy: null })
        .where(eq(schema.application.id, s.application.id));
      expect(await offered(args, s, s.head.id, 'HEAD_RECRUITER')).toEqual(no);
    });
  });
});

describe('the interviewer follows the Team Lead of the application [D189, D196]', () => {
  release();

  it('invites the current Team Lead and keeps the decision recorded for the earlier one', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const next = await addUser(args, 'TEAM_LEAD', s.verticalId);
      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: next.id, tlDecidedFor: s.teamLead.id })
        .where(eq(schema.application.id, s.application.id));
      const response = await scheduleRoute(args, s.head.identity)(
        s.application.id,
        request(),
      );
      expect(response.status).toBe(200);
      expect(
        (await interviewsOf(args, s.application.id)).find(
          (row) => row.kind === 'TL_INTERVIEW',
        )!.interviewerId,
      ).toBe(next.id);
      expect(await stored(args, s.application.id)).toMatchObject({
        teamLeadId: next.id,
        tlDecidedBy: s.teamLead.id,
        tlDecidedFor: s.teamLead.id,
      });
    });
  });
});

describe('addressees of a scheduled interview [STORY-PIPE-04-1, D93]', () => {
  release();

  const recipientsAfter = async (args: Args, s: Scenario) => {
    const response = await scheduleRoute(args, s.head.identity)(
      s.application.id,
      request(),
    );
    expect(response.status).toBe(200);
    const events = await eventsOf(args, s.application.id);
    return events.map(
      (event) =>
        (event.payload as { recipientUserIds?: string[] }).recipientUserIds,
    );
  };

  it('names the Team Lead of the application on the stage change only', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      expect(await recipientsAfter(args, s)).toEqual([
        [s.teamLead.id],
        undefined,
      ]);
    });
  });

  it('never names the actor', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: s.head.id })
        .where(eq(schema.application.id, s.application.id));
      expect(await recipientsAfter(args, s)).toEqual([undefined, undefined]);
    });
  });
});
