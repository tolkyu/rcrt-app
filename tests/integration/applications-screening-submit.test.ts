import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applicationIdParamsSchema,
  applicationSchema,
  startScreeningSchema,
  submitToTeamLeadSchema,
} from '../../lib/schemas/application';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  startScreening,
  submitToTeamLead,
} from '../../server/services/application-transition-screening';
import {
  addApplication,
  addCandidate,
  addUser,
  addVacancy,
  addVertical,
  counts,
  problem,
  world,
  type Args,
  type Identity,
  type StageValue,
} from '../support/application-world';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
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

const MEET = 'https://meet.google.com/abc-defg-hij';
const OTHER_MEET = 'https://meet.google.com/xyz-wvut-srq';
const SCHEDULED = '2026-11-17T10:00:00+02:00';
const NOTES = 'Досвід у Facebook Ads, працював із білим трафіком';
const SUMMARY = 'Сильний кандидат, готовий до співбесіди';

function routes(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const start = defineRoute(
    {
      method: 'POST',
      path: '/applications/{applicationId}/start-screening',
      operationId: 'startScreening',
      permission: 'application.read',
      requireGrant: 'application.move.in_work',
      idempotent: true,
      summary: 'Start',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body: startScreeningSchema,
      response: applicationSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      startScreening(ctx, params.applicationId, body, idempotencyKey),
  );
  const submit = defineRoute(
    {
      method: 'POST',
      path: '/applications/{applicationId}/submit-to-tl',
      operationId: 'submitToTeamLead',
      permission: 'application.read',
      requireGrant: 'application.move.submitted_to_tl',
      idempotent: true,
      summary: 'Submit',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body: submitToTeamLeadSchema,
      response: applicationSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      submitToTeamLead(ctx, params.applicationId, body, idempotencyKey),
  );
  const send =
    (handler: typeof start, action: string) =>
    (applicationId: string, body: unknown, key: string | null = randomUUID()) =>
      handler(
        new Request(
          `${TEST_APP_URL}/api/v1/applications/${applicationId}/${action}`,
          {
            method: 'POST',
            headers: {
              origin: TEST_APP_URL,
              'content-type': 'application/json',
              'x-csrf-protection': '1',
              ...(key === null ? {} : { 'idempotency-key': key }),
            },
            body: JSON.stringify(body),
          },
        ),
        { params: Promise.resolve({ applicationId }) },
      );
  return {
    start: send(start, 'start-screening'),
    submit: send(submit, 'submit-to-tl'),
  };
}

const startBody = (extra: object = {}) => ({
  expectedVersion: 1,
  scheduledAt: SCHEDULED,
  ...extra,
});
const submitBody = (extra: object = {}) => ({
  expectedVersion: 2,
  meetUrl: MEET,
  screeningNotes: NOTES,
  tlSummary: SUMMARY,
  ...extra,
});

async function scenario(
  args: Args,
  options: {
    stage?: StageValue;
    vacancy?: Partial<typeof schema.vacancy.$inferInsert>;
    withTeamLead?: boolean;
  } = {},
) {
  const w = await world(args);
  const teamLead = await addUser(args, 'TEAM_LEAD', w.verticalId);
  const colleague = await addUser(args, 'RECRUITER', w.verticalId);
  const vacancyId =
    options.withTeamLead === false && !options.vacancy
      ? w.vacancyId
      : await addVacancy(args, {
          verticalId: w.verticalId,
          positionId: w.positionId,
          createdBy: w.head.id,
          ...(options.withTeamLead === false
            ? {}
            : { teamLeadId: teamLead.id }),
          ...options.vacancy,
        });
  const candidateId = await addCandidate(args, {
    verticalId: w.verticalId,
    sourcerId: colleague.id,
  });
  const application = await addApplication(args, {
    candidateId,
    vacancyId,
    verticalId: w.verticalId,
    positionId: w.positionId,
    ownerId: args.user.id,
    sourcerId: colleague.id,
    ...(options.stage ? { stage: options.stage } : {}),
  });
  await recountStageCounts(args.ctx.db);
  return { ...w, vacancyId, teamLead, colleague, candidateId, application };
}

const stored = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

const interviewsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.interview)
    .where(eq(schema.interview.applicationId, applicationId))
    .orderBy(asc(schema.interview.createdAt), asc(schema.interview.id));

const eventsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.applicationId, applicationId))
    .orderBy(asc(schema.entityEvent.id));

const serialized = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? item.toString() : item,
  );

const recounted = async (args: Args, vacancyId: string) => {
  const before = await counts(args, vacancyId);
  await recountStageCounts(args.ctx.db);
  expect(await counts(args, vacancyId)).toEqual(before);
  return before;
};

describe('POST /api/v1/applications/{id}/start-screening [PIPE-01, T04, HIST-01]', () => {
  it('moves NEW to IN_WORK with a SCHEDULED screening, counters equal the recount, events and audit without free text', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      args.at(new Date('2026-11-16T09:30:00Z'));
      const now = args.ctx.clock.now();
      const response = await routes(args, args.identity).start(
        s.application.id,
        startBody({ meetUrl: MEET }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(applicationSchema.parse(await response.json())).toMatchObject({
        stage: 'IN_WORK',
        version: 2,
      });
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        stage: 'IN_WORK',
        maxStageReached: 2,
        teamLeadId: null,
        tlDecision: null,
      });
      expect(row.stageEnteredAt).toEqual(now);
      const [call] = await interviewsOf(args, s.application.id);
      expect(call).toMatchObject({
        kind: 'SCREENING',
        status: 'SCHEDULED',
        meetUrl: MEET,
        interviewerId: args.user.id,
        createdBy: args.user.id,
        durationMinutes: 45,
      });
      expect(call!.scheduledAt).toEqual(new Date(SCHEDULED));
      expect(await recounted(args, s.vacancyId)).toEqual({
        NEW: 0,
        IN_WORK: 1,
      });
      const events = await eventsOf(args, s.application.id);
      expect(events.map(({ type }) => type)).toEqual([
        'application.stage_changed',
        'interview.scheduled',
      ]);
      expect(events[0]!.payload).toEqual({
        v: 1,
        from: 'NEW',
        to: 'IN_WORK',
        via: 'START_SCREENING',
      });
      expect(events[1]!.payload).toEqual({
        v: 1,
        kind: 'SCREENING',
        interviewId: call!.id,
      });
      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, s.application.id));
      expect(audits).toHaveLength(1);
      expect(serialized(audits)).not.toContain('meet.google.com');
      const feed = await args.ctx.db
        .select()
        .from(schema.changeFeed)
        .where(eq(schema.changeFeed.entityId, s.application.id));
      expect(feed).toMatchObject([
        { entityType: 'application', verticalId: s.verticalId },
      ]);
    });
  });

  it('lets the owner, a Head Recruiter of the vertical and an Admin start; sourcer-only, stranger, other vertical, Team Lead, HR and Finance are refused', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const stranger = await addUser(args, 'RECRUITER', s.verticalId);
      const outsider = await addUser(
        args,
        'HEAD_RECRUITER',
        await addVertical(args),
      );
      const denied: [string, Identity, number][] = [
        ['sourcer only', s.colleague.identity, 403],
        ['team lead', s.teamLead.identity, 403],
        [
          'hr',
          (await addUser(args, 'HR', s.verticalId, { aal: 'aal2' })).identity,
          403,
        ],
        [
          'head hr',
          (await addUser(args, 'HEAD_HR', s.verticalId, { aal: 'aal2' }))
            .identity,
          403,
        ],
        [
          'finance',
          (await addUser(args, 'FINANCE', null, { aal: 'aal2' })).identity,
          404,
        ],
        ['stranger', stranger.identity, 404],
        ['other vertical', outsider.identity, 404],
      ];
      for (const [label, identity, status] of denied) {
        const response = await routes(args, identity).start(
          s.application.id,
          label === 'team lead' ? { unexpected: true } : startBody(),
        );
        expect(response.status, label).toBe(status);
      }
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
      expect(
        (await routes(args, args.identity).start(randomUUID(), startBody()))
          .status,
      ).toBe(404);

      expect(
        (
          await routes(args, s.head.identity).start(
            s.application.id,
            startBody(),
          )
        ).status,
      ).toBe(200);
      const second = await addApplication(args, {
        candidateId: await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: s.colleague.id,
        }),
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: s.colleague.id,
        sourcerId: s.colleague.id,
      });
      await recountStageCounts(args.ctx.db);
      expect(
        (await routes(args, admin.identity).start(second.id, startBody()))
          .status,
      ).toBe(200);
      expect(await recounted(args, s.vacancyId)).toEqual({
        NEW: 0,
        IN_WORK: 2,
      });
    });
  });

  it('refuses with 409 and leaves rows and counters alone: stale version, wrong stage, ON_HOLD, FILLED; 400 for a bad body', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      const stale = await api.start(
        s.application.id,
        startBody({ expectedVersion: 7 }),
      );
      expect(stale.status).toBe(409);
      expect((await problem(stale)).code).toBe('STALE_STATE');

      for (const body of [
        { expectedVersion: 1 },
        startBody({ meetUrl: 'https://example.com/abc-defg-hij' }),
        startBody({ unexpected: 1 }),
        startBody({ scheduledAt: 'завтра' }),
        startBody({ scheduledAt: '0000-01-01T00:00:00.000Z' }),
        startBody({ scheduledAt: '2101-01-01T00:00:00.000Z' }),
      ]) {
        const response = await api.start(s.application.id, body);
        expect(response.status).toBe(400);
      }
      expect(
        (await api.start(s.application.id, startBody(), null)).status,
      ).toBe(400);

      for (const [status, code] of [
        ['ON_HOLD', 'VACANCY_ON_HOLD'],
        ['FILLED', 'VACANCY_NOT_OPEN'],
      ] as const) {
        const blocked = await scenario(args, { vacancy: { status } });
        const response = await routes(args, args.identity).start(
          blocked.application.id,
          startBody(),
        );
        expect(response.status, status).toBe(409);
        expect((await problem(response)).code).toBe(code);
        expect((await stored(args, blocked.application.id)).stage).toBe('NEW');
        expect(await interviewsOf(args, blocked.application.id)).toHaveLength(
          0,
        );
      }

      const started = await scenario(args, { stage: 'IN_WORK' });
      const wrong = await routes(args, args.identity).start(
        started.application.id,
        startBody(),
      );
      expect(wrong.status).toBe(409);
      expect((await problem(wrong)).code).toBe('INVALID_TRANSITION');
      expect((await stored(args, s.application.id)).version).toBe(1);
      expect(await recounted(args, s.vacancyId)).toEqual({ NEW: 1 });
    });
  });

  it('replays a retry with the same key, refuses the same key with another body, and writes once', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      const key = randomUUID();
      const first = await api.start(s.application.id, startBody(), key);
      expect(first.status).toBe(200);
      const replay = await api.start(s.application.id, startBody(), key);
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(await first.json());
      expect(await interviewsOf(args, s.application.id)).toHaveLength(1);
      expect(await eventsOf(args, s.application.id)).toHaveLength(2);
      const reused = await api.start(
        s.application.id,
        startBody({ meetUrl: MEET }),
        key,
      );
      expect(reused.status).toBe(409);
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await recounted(args, s.vacancyId)).toEqual({
        NEW: 0,
        IN_WORK: 1,
      });
    });
  });
});

describe('POST /api/v1/applications/{id}/submit-to-tl [PIPE-01, PIPE-04, T05, HIST-01]', () => {
  it('completes the screening, freezes the Team Lead, sets reminders in working days and keeps notes only in the side row', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      expect((await api.start(s.application.id, startBody())).status).toBe(200);
      args.at(new Date('2026-11-16T09:30:00Z'));
      const now = args.ctx.clock.now();
      const response = await api.submit(s.application.id, submitBody());
      expect(response.status).toBe(200);
      expect(applicationSchema.parse(await response.json())).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 3,
      });
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        maxStageReached: 3,
        teamLeadId: s.teamLead.id,
        tlDecision: 'PENDING',
        tlDecidedAt: null,
        tlDecidedBy: null,
        tlRemindOn: '2026-11-18',
        tlEscalateOn: '2026-11-20',
      });
      expect(row.submittedAt).toEqual(now);
      expect(row.stageEnteredAt).toEqual(now);
      const interviews = await interviewsOf(args, s.application.id);
      expect(interviews).toHaveLength(1);
      expect(interviews[0]).toMatchObject({
        status: 'COMPLETED',
        meetUrl: MEET,
      });
      expect(interviews[0]!.completedAt).toEqual(now);
      expect(await recounted(args, s.vacancyId)).toEqual({
        NEW: 0,
        IN_WORK: 0,
        SUBMITTED_TO_TL: 1,
      });

      const events = await eventsOf(args, s.application.id);
      expect(events.map(({ type }) => type)).toEqual([
        'application.stage_changed',
        'interview.scheduled',
        'application.stage_changed',
        'interview.completed',
      ]);
      expect(events[2]!.payload).toEqual({
        v: 1,
        from: 'IN_WORK',
        to: 'SUBMITTED_TO_TL',
        via: 'SUBMIT_TO_TL',
        recipientUserIds: [s.teamLead.id],
      });
      const [pii] = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, events[3]!.id));
      expect(pii!.data).toEqual({ screeningNotes: NOTES, tlSummary: SUMMARY });
      const everything = serialized([
        events,
        await args.ctx.db.select().from(schema.auditLog),
        await args.ctx.db.select().from(schema.changeFeed),
      ]);
      expect(everything).not.toContain('Facebook Ads');
      expect(everything).not.toContain('Сильний кандидат');
      expect(everything).not.toContain('meet.google.com');
    });
  });

  it('uses the stored Meet link when the body has none, lets a body link replace it, and inserts a completed screening when none is open', async () => {
    await fixture.run(async (args) => {
      const stored1 = await scenario(args);
      const api = routes(args, args.identity);
      await api.start(stored1.application.id, startBody({ meetUrl: MEET }));
      const withoutLink = submitBody({ meetUrl: undefined });
      expect(
        (await api.submit(stored1.application.id, withoutLink)).status,
      ).toBe(200);
      expect(
        (await interviewsOf(args, stored1.application.id))[0]!.meetUrl,
      ).toBe(MEET);

      const replaced = await scenario(args);
      await api.start(replaced.application.id, startBody({ meetUrl: MEET }));
      expect(
        (
          await api.submit(
            replaced.application.id,
            submitBody({ meetUrl: OTHER_MEET }),
          )
        ).status,
      ).toBe(200);
      expect(
        (await interviewsOf(args, replaced.application.id))[0]!.meetUrl,
      ).toBe(OTHER_MEET);

      const bare = await scenario(args, { stage: 'IN_WORK' });
      expect(
        (
          await api.submit(
            bare.application.id,
            submitBody({ expectedVersion: 1 }),
          )
        ).status,
      ).toBe(200);
      const [created] = await interviewsOf(args, bare.application.id);
      expect(created).toMatchObject({
        kind: 'SCREENING',
        status: 'COMPLETED',
        meetUrl: MEET,
      });
      expect(await recounted(args, bare.vacancyId)).toEqual({
        SUBMITTED_TO_TL: 1,
        IN_WORK: 0,
      });
    });
  });

  it('refuses with 409 when the link is missing, the vacancy has no Team Lead, is ON_HOLD or FILLED, the stage is wrong or the version is stale', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, args.identity);
      const withoutLink = submitBody({
        expectedVersion: 1,
        meetUrl: undefined,
      });
      const cases: [string, Parameters<typeof scenario>[1], object, string][] =
        [
          ['link', { stage: 'IN_WORK' }, withoutLink, 'MEET_LINK_REQUIRED'],
          [
            'no team lead',
            { stage: 'IN_WORK', withTeamLead: false },
            submitBody({ expectedVersion: 1 }),
            'VACANCY_HAS_NO_TEAM_LEAD',
          ],
          [
            'on hold',
            { stage: 'IN_WORK', vacancy: { status: 'ON_HOLD' } },
            submitBody({ expectedVersion: 1 }),
            'VACANCY_ON_HOLD',
          ],
          [
            'filled',
            { stage: 'IN_WORK', vacancy: { status: 'FILLED' } },
            submitBody({ expectedVersion: 1 }),
            'VACANCY_NOT_OPEN',
          ],
          [
            'wrong stage',
            {},
            submitBody({ expectedVersion: 1 }),
            'INVALID_TRANSITION',
          ],
          [
            'stale',
            { stage: 'IN_WORK' },
            submitBody({ expectedVersion: 9 }),
            'STALE_STATE',
          ],
        ];
      for (const [label, options, body, code] of cases) {
        const s = await scenario(args, options);
        const response = await api.submit(s.application.id, body);
        expect(response.status, label).toBe(409);
        expect((await problem(response)).code, label).toBe(code);
        const row = await stored(args, s.application.id);
        expect(row.version, label).toBe(1);
        expect(row.tlDecision, label).toBeNull();
        expect(await interviewsOf(args, s.application.id)).toHaveLength(0);
        await recounted(args, s.vacancyId);
      }
    });
  });

  it('answers 400 for empty notes, a malformed link and unknown fields, 403 for a Team Lead and for a sourcer who is not the owner, 404 out of scope', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, { stage: 'IN_WORK' });
      const api = routes(args, args.identity);
      for (const body of [
        submitBody({ expectedVersion: 1, screeningNotes: '   ' }),
        submitBody({ expectedVersion: 1, tlSummary: '' }),
        submitBody({ expectedVersion: 1, tlSummary: 'я'.repeat(501) }),
        submitBody({ expectedVersion: 1, meetUrl: 'meet.google.com/abc' }),
        submitBody({ expectedVersion: 1, extra: true }),
      ])
        expect((await api.submit(s.application.id, body)).status).toBe(400);

      const body = submitBody({ expectedVersion: 1 });
      expect(
        (await routes(args, s.teamLead.identity).submit(s.application.id, body))
          .status,
      ).toBe(403);
      expect(
        (
          await routes(args, s.colleague.identity).submit(
            s.application.id,
            body,
          )
        ).status,
      ).toBe(403);
      const stranger = await addUser(args, 'RECRUITER', s.verticalId);
      expect(
        (await routes(args, stranger.identity).submit(s.application.id, body))
          .status,
      ).toBe(404);
      expect((await stored(args, s.application.id)).stage).toBe('IN_WORK');
    });
  });

  it('replays a retry with the same key and refuses the key with another body', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, { stage: 'IN_WORK' });
      const api = routes(args, args.identity);
      const key = randomUUID();
      const body = submitBody({ expectedVersion: 1 });
      const first = await api.submit(s.application.id, body, key);
      expect(first.status).toBe(200);
      const replay = await api.submit(s.application.id, body, key);
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.application.id)).toHaveLength(2);
      const reused = await api.submit(
        s.application.id,
        { ...body, tlSummary: 'Інший підсумок' },
        key,
      );
      expect(reused.status).toBe(409);
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await recounted(args, s.vacancyId)).toEqual({
        IN_WORK: 0,
        SUBMITTED_TO_TL: 1,
      });
    });
  });
});

describe('forward actions: cancelled vacancy, MFA and write limit [PIPE-10, VIS-02, SEC-CORE-09]', () => {
  it.each([
    ['start', undefined, startBody()],
    ['submit', 'IN_WORK', submitBody({ expectedVersion: 1 })],
  ] as const)(
    '%s refuses a CANCELLED vacancy with VACANCY_NOT_OPEN and writes nothing',
    async (action, stage, body) => {
      await fixture.run(async (args) => {
        const api = routes(args, args.identity);
        const cancelled = await scenario(args, {
          ...(stage ? { stage } : {}),
          vacancy: { status: 'CANCELLED' },
        });
        const refused = await api[action](cancelled.application.id, body);
        expect(refused.status).toBe(409);
        expect((await problem(refused)).code).toBe('VACANCY_NOT_OPEN');

        expect((await stored(args, cancelled.application.id)).version).toBe(1);
        expect(await eventsOf(args, cancelled.application.id)).toHaveLength(0);
      });
    },
  );

  it('answers 401 MFA_REQUIRED to an Admin at aal1 on start-screening and submit-to-tl and writes nothing', async () => {
    await fixture.run(async (args) => {
      const fresh = await scenario(args);
      const working = await scenario(args, { stage: 'IN_WORK' });
      const admin = await addUser(args, 'ADMIN', null);
      const api = routes(args, admin.identity);
      for (const response of [
        await api.start(fresh.application.id, startBody()),
        await api.submit(
          working.application.id,
          submitBody({ expectedVersion: 1 }),
        ),
      ]) {
        expect(response.status).toBe(401);
        expect((await problem(response)).code).toBe('MFA_REQUIRED');
      }
      for (const s of [fresh, working])
        expect((await stored(args, s.application.id)).version).toBe(1);
    });
  });

  it('shares the 30 candidate writes per user per minute between start and submit, then 429 RATE_LIMITED', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      const api = routes(args, args.identity);
      for (let attempt = 0; attempt < 30; attempt++)
        expect((await api.start(randomUUID(), startBody())).status).toBe(404);
      for (const response of [
        await api.start(s.application.id, startBody()),
        await api.submit(s.application.id, submitBody({ expectedVersion: 1 })),
      ]) {
        expect(response.status).toBe(429);
        expect((await problem(response)).code).toBe('RATE_LIMITED');
      }
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
    });
  });
});

describe('stage counter drift [ADR-024 §5.4]', () => {
  it('rolls the whole transition back with a 500 when the source counter is already zero', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args);
      await args.ctx.db
        .update(schema.vacancyStageCount)
        .set({ count: 0 })
        .where(eq(schema.vacancyStageCount.vacancyId, s.vacancyId));
      const response = await routes(args, args.identity).start(
        s.application.id,
        startBody(),
      );
      expect(response.status).toBe(500);
      expect((await stored(args, s.application.id)).version).toBe(1);
      expect(await interviewsOf(args, s.application.id)).toHaveLength(0);
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
    });
  });
});

describe('mutation timing', () => {
  it('reports start-screening and submit-to-tl latency over repeated calls', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, args.identity);
      const started: number[] = [];
      const submitted: number[] = [];
      for (let round = 0; round < 15; round += 1) {
        const s = await scenario(args);
        let at = performance.now();
        expect((await api.start(s.application.id, startBody())).status).toBe(
          200,
        );
        started.push(performance.now() - at);
        at = performance.now();
        expect((await api.submit(s.application.id, submitBody())).status).toBe(
          200,
        );
        submitted.push(performance.now() - at);
      }
      const p = (values: number[], q: number) =>
        [...values].sort((a, b) => a - b)[
          Math.min(values.length - 1, Math.ceil(values.length * q) - 1)
        ]!;
      console.info(
        `timing ms start p50=${p(started, 0.5).toFixed(1)} p95=${p(started, 0.95).toFixed(1)} submit p50=${p(submitted, 0.5).toFixed(1)} p95=${p(submitted, 0.95).toFixed(1)}`,
      );
      expect(p(started, 0.95)).toBeLessThan(1000);
      expect(p(submitted, 0.95)).toBeLessThan(1000);
    });
  });
});
