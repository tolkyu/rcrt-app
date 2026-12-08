import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applicationSchema,
  createApplicationSchema,
} from '../../lib/schemas/application';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import {
  ActiveApplicationInGroupError,
  insertApplication,
} from '../../server/repositories/application';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { createApplication } from '../../server/services/application-create';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
let privileged: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
  privileged = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close(), privileged.close()]);
});

type Args = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
type Identity = Args['identity'];
type Role =
  | 'ADMIN'
  | 'HEAD_RECRUITER'
  | 'RECRUITER'
  | 'HEAD_HR'
  | 'HR'
  | 'TEAM_LEAD'
  | 'FINANCE';
interface Created {
  id: string;
  candidateId: string;
  vacancyId: string;
  verticalId: string;
  positionId: string | null;
  stage: string;
  ownerId: string;
  sourcerId: string;
  sourceType: string;
  version: number;
}
interface Problem {
  code: string;
  errors?: { path: string; code: string }[];
  details?: Record<string, string>;
}

function route(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const post = defineRoute(
    {
      method: 'POST',
      path: '/applications',
      operationId: 'createApplication',
      permission: 'application.read',
      requireGrant: 'application.create',
      idempotent: true,
      summary: 'Create',
      tags: ['Applications'],
      body: createApplicationSchema,
      response: applicationSchema,
      successStatus: 201,
      errors: [403, 404, 409],
    },
    (ctx, { body, idempotencyKey }) =>
      createApplication(ctx, body, idempotencyKey),
  );
  return (body: unknown, key: string | null = randomUUID()) =>
    post(
      new Request(`${TEST_APP_URL}/api/v1/applications`, {
        method: 'POST',
        headers: {
          origin: TEST_APP_URL,
          'content-type': 'application/json',
          'x-csrf-protection': '1',
          ...(key === null ? {} : { 'idempotency-key': key }),
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({}) },
    );
}

async function addUser(
  args: Args,
  role: Role,
  verticalId: string | null,
  options: {
    active?: boolean;
    activated?: boolean;
    aal?: 'aal1' | 'aal2';
  } = {},
) {
  const id = randomUUID();
  const authUserId = randomUUID();
  const session = await args.provider.issueSession(authUserId);
  const now = args.ctx.clock.now();
  const active = options.active ?? true;
  await args.ctx.db.insert(schema.appUser).values({
    id,
    authUserId,
    email: `${id}@fixture.test`,
    fullName: `Користувач ${role}`,
    activatedAt: options.activated === false ? null : now,
    isActive: active,
    deactivatedAt: active ? null : now,
  });
  await args.ctx.db
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  await args.ctx.db.insert(schema.userSession).values({
    userId: id,
    sessionId: session.sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
    ...(options.aal === 'aal2' ? { mfaVerifiedAt: now } : {}),
  });
  return {
    id,
    identity: {
      authUserId,
      sessionId: session.sessionId,
      aal: options.aal ?? 'aal1',
    } as Identity,
  };
}

async function addVertical(args: Args) {
  const id = randomUUID();
  await args.ctx.db
    .insert(schema.vertical)
    .values({ id, name: `Вертикаль ${id}` });
  return id;
}

async function addPosition(args: Args, verticalId: string, createdBy: string) {
  const id = randomUUID();
  await args.ctx.db.insert(schema.position).values({
    id,
    verticalId,
    name: `Медіабаєр ${id}`,
    nameKey: `mediabayer-${id}`,
    createdBy,
  });
  return id;
}

async function addVacancy(
  args: Args,
  values: {
    verticalId: string;
    positionId: string | null;
    createdBy: string;
  } & Partial<typeof schema.vacancy.$inferInsert>,
) {
  const id = randomUUID();
  const now = args.ctx.clock.now();
  const status = values.status ?? 'OPEN';
  await args.ctx.db.insert(schema.vacancy).values({
    id,
    title: 'Медіабаєр — Facebook',
    recruiterInitiated: true,
    status,
    openedAt: status === 'DRAFT' ? null : now,
    ...(status === 'FILLED' || status === 'CANCELLED'
      ? { closedAt: now, cancelledAt: status === 'CANCELLED' ? now : null }
      : {}),
    ...values,
  });
  return id;
}

async function addCandidate(
  args: Args,
  values: {
    verticalId: string;
    sourcerId: string;
  } & Partial<typeof schema.candidate.$inferInsert>,
) {
  const id = randomUUID();
  await args.ctx.db.insert(schema.candidate).values({
    id,
    fullName: 'Катерина Бойко',
    searchName: 'катерина бойко',
    ownerId: values.sourcerId,
    sourcerSince: new Date('2026-11-01T00:00:00Z'),
    lastActivityAt: new Date('2026-11-01T00:00:00Z'),
    createdBy: values.sourcerId,
    ...values,
  });
  return id;
}

async function world(args: Args) {
  const verticalId = args.user.verticalId;
  const head = await addUser(args, 'HEAD_RECRUITER', verticalId);
  const positionId = await addPosition(args, verticalId, head.id);
  const vacancyId = await addVacancy(args, {
    verticalId,
    positionId,
    createdBy: head.id,
  });
  const candidateId = await addCandidate(args, {
    verticalId,
    sourcerId: args.user.id,
  });
  return { verticalId, head, positionId, vacancyId, candidateId };
}

const problem = async (response: Response) =>
  (await response.json()) as Problem & { requestId?: string };

const applicationsOf = (args: Args, candidateId: string) =>
  args.ctx.db
    .select()
    .from(schema.application)
    .where(eq(schema.application.candidateId, candidateId));

const counts = async (args: Args, vacancyId: string) =>
  Object.fromEntries(
    (
      await args.ctx.db
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId))
        .orderBy(asc(schema.vacancyStageCount.stage))
    ).map((row) => [row.stage, row.count]),
  );

describe('POST /api/v1/applications over HTTP [STORY-CAND-03-1, CAND-03, D142, D148, T01]', () => {
  it('adds the story candidate at NEW: copies the vacancy, takes the sourcer as owner, bumps activity and the NEW counter, writes event and audit', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const lead = await addUser(args, 'TEAM_LEAD', w.verticalId);
      const withLead = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: await addPosition(args, w.verticalId, w.head.id),
        createdBy: w.head.id,
        recruiterInitiated: false,
        teamLeadId: lead.id,
      });
      const mine = route(args, args.identity);

      const response = await mine({
        candidateId: w.candidateId,
        vacancyId: w.vacancyId,
      });
      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      const created = (await response.json()) as Created;
      expect(created).toMatchObject({
        candidateId: w.candidateId,
        vacancyId: w.vacancyId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        stage: 'NEW',
        ownerId: args.user.id,
        sourcerId: args.user.id,
        sourceType: 'DIRECT',
        version: 1,
      });

      const [row] = await applicationsOf(args, w.candidateId);
      expect(row).toMatchObject({
        id: created.id,
        teamLeadId: null,
        stage: 'NEW',
        maxStageReached: 1,
        createdBy: args.user.id,
        closedAt: null,
        routed: false,
        deletedAt: null,
      });
      expect(row!.stageEnteredAt).toEqual(args.ctx.clock.now());
      expect(row!.lastActivityAt).toEqual(args.ctx.clock.now());

      const [candidate] = await args.ctx.db
        .select()
        .from(schema.candidate)
        .where(eq(schema.candidate.id, w.candidateId));
      expect(candidate!.lastActivityAt).toEqual(args.ctx.clock.now());
      expect(candidate!.version).toBe(1);
      expect(await counts(args, w.vacancyId)).toEqual({ NEW: 1 });

      const [events, audits] = await Promise.all([
        args.ctx.db
          .select()
          .from(schema.entityEvent)
          .where(eq(schema.entityEvent.applicationId, created.id)),
        args.ctx.db
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.entityId, created.id)),
      ]);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'application.created',
        actorId: args.user.id,
        verticalId: w.verticalId,
        vacancyId: w.vacancyId,
        candidateId: w.candidateId,
        subjectType: 'application',
        subjectId: created.id,
        payload: {
          v: 1,
          vacancyId: w.vacancyId,
          sourceType: 'DIRECT',
          ownerId: args.user.id,
        },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: 'application.created',
        entityType: 'application',
        candidateId: w.candidateId,
        actorId: args.user.id,
        after: { vacancyId: w.vacancyId, stage: 'NEW', ownerId: args.user.id },
      });

      const second = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
      });
      const led = (await (
        await mine({ candidateId: second, vacancyId: withLead })
      ).json()) as Created;
      const [ledRow] = await applicationsOf(args, second);
      expect(led.id).toBe(ledRow!.id);
      expect(ledRow!.teamLeadId).toBe(lead.id);
    });
  });

  it('keeps vacancy_stage_count equal to a live recount of the applications [ADR-021 decision 11, ERD §2.6]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const other = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: await addPosition(args, w.verticalId, w.head.id),
        createdBy: w.head.id,
      });
      const mine = route(args, args.identity);
      const candidates = [w.candidateId];
      for (let i = 0; i < 2; i++)
        candidates.push(
          await addCandidate(args, {
            verticalId: w.verticalId,
            sourcerId: args.user.id,
          }),
        );
      for (const candidateId of candidates)
        expect(
          (await mine({ candidateId, vacancyId: w.vacancyId })).status,
        ).toBe(201);
      expect(
        (await mine({ candidateId: candidates[0], vacancyId: other })).status,
      ).toBe(201);
      expect(await counts(args, w.vacancyId)).toEqual({ NEW: 3 });
      expect(await counts(args, other)).toEqual({ NEW: 1 });

      const recount = await args.ctx.db.execute(sql`
        select a.vacancy_id as "vacancyId", a.stage, count(*)::int as count
        from app.application a where a.deleted_at is null group by a.vacancy_id, a.stage`);
      const stored = await args.ctx.db.select().from(schema.vacancyStageCount);
      const key = (row: { vacancyId: string; stage: string; count: number }) =>
        `${row.vacancyId}|${row.stage}|${row.count}`;
      expect(stored.map(key).sort()).toEqual(
        recount.map((row) => key(row as never)).sort(),
      );
    });
  });

  it('backfills the counters from existing applications in the migration and the seed recount, deleted ones excluded [ADR-021 decision 11]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const now = args.ctx.clock.now();
      const direct = async (
        stage: (typeof schema.application.$inferInsert)['stage'],
        extra: Partial<typeof schema.application.$inferInsert> = {},
      ) => {
        await args.ctx.db.insert(schema.application).values({
          candidateId: await addCandidate(args, {
            verticalId: w.verticalId,
            sourcerId: args.user.id,
          }),
          vacancyId: w.vacancyId,
          verticalId: w.verticalId,
          positionId: w.positionId,
          stage,
          maxStageReached: stage === 'NEW' ? 1 : 2,
          ownerId: args.user.id,
          sourcerId: args.user.id,
          sourceType: 'DIRECT',
          stageEnteredAt: now,
          lastActivityAt: now,
          ...(stage === 'WITHDRAWN' ? { closedAt: now } : {}),
          ...extra,
        });
      };
      await direct('NEW');
      await direct('NEW');
      await direct('IN_WORK');
      await direct('WITHDRAWN');
      await direct('NEW', {
        deletedAt: now,
        deletedBy: args.user.id,
        deleteReason: 'Тест',
      });
      expect(await counts(args, w.vacancyId)).toEqual({});

      const backfill = readFileSync(
        'server/db/migrations/0023_application_create.sql',
        'utf8',
      )
        .split('--> statement-breakpoint')
        .find((statement) =>
          statement
            .trimStart()
            .startsWith('INSERT INTO "app"."vacancy_stage_count"'),
        );
      expect(backfill).toBeDefined();
      await args.ctx.db.execute(sql.raw(backfill!));
      const expected = { IN_WORK: 1, NEW: 2, WITHDRAWN: 1 };
      expect(await counts(args, w.vacancyId)).toEqual(expected);

      await recountStageCounts(args.ctx.db);
      expect(await counts(args, w.vacancyId)).toEqual(expected);
      await direct('NEW');
      await recountStageCounts(args.ctx.db);
      expect(await counts(args, w.vacancyId)).toEqual({
        ...expected,
        NEW: 3,
      });

      await args.ctx.db
        .insert(schema.vacancyStageCount)
        .values({ vacancyId: w.vacancyId, stage: 'OFFER', count: 4 });
      await recountStageCounts(args.ctx.db);
      expect(await counts(args, w.vacancyId)).toEqual({
        ...expected,
        NEW: 3,
        OFFER: 0,
      });
    });
  });

  it('refuses the roles without a create grant and keeps Finance out of the route [PRD §2.3, authz matrix application.create]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const body = { candidateId: w.candidateId, vacancyId: w.vacancyId };
      for (const role of ['HR', 'TEAM_LEAD', 'HEAD_HR'] as const) {
        const user = await addUser(args, role, w.verticalId);
        const response = await route(args, user.identity)(body);
        expect(response.status, role).toBe(403);
        expect((await problem(response)).code).toBe('FORBIDDEN');
      }
      const finance = await addUser(args, 'FINANCE', null, { aal: 'aal2' });
      const hidden = await route(args, finance.identity)(body);
      expect(hidden.status).toBe(404);
      const withoutTotp = await addUser(args, 'ADMIN', null);
      const withheld = await route(args, withoutTotp.identity)(body);
      expect(withheld.status).toBe(401);
      expect((await problem(withheld)).code).toBe('MFA_REQUIRED');
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
      expect(await counts(args, w.vacancyId)).toEqual({});
    });
  });

  it('lets a Head Recruiter and an Admin add any candidate of the vertical, the owner staying the sourcer [D142]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const second = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: await addPosition(args, w.verticalId, w.head.id),
        createdBy: w.head.id,
      });
      const byHead = await route(
        args,
        w.head.identity,
      )({ candidateId: w.candidateId, vacancyId: w.vacancyId });
      expect(byHead.status).toBe(201);
      expect(((await byHead.json()) as Created).ownerId).toBe(args.user.id);
      const byAdmin = await route(
        args,
        admin.identity,
      )({ candidateId: w.candidateId, vacancyId: second });
      expect(byAdmin.status).toBe(201);
      const [created] = await args.ctx.db
        .select()
        .from(schema.application)
        .where(
          and(
            eq(schema.application.vacancyId, second),
            eq(schema.application.candidateId, w.candidateId),
          ),
        );
      expect(created).toMatchObject({
        ownerId: args.user.id,
        sourcerId: args.user.id,
        createdBy: admin.id,
      });
    });
  });

  it('answers one 404 for a candidate or vacancy the caller cannot read, in another vertical, assigned elsewhere, deleted or unknown [VIS-02, D92, IDOR]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const stranger = await addUser(args, 'RECRUITER', w.verticalId);
      const crypto = await addVertical(args);
      const outsider = await addUser(args, 'RECRUITER', crypto);
      const cryptoHead = await addUser(args, 'HEAD_RECRUITER', crypto);
      const cryptoPosition = await addPosition(args, crypto, cryptoHead.id);
      const cryptoVacancy = await addVacancy(args, {
        verticalId: crypto,
        positionId: cryptoPosition,
        createdBy: cryptoHead.id,
      });
      const assigned = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: await addPosition(args, w.verticalId, w.head.id),
        createdBy: w.head.id,
      });
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: assigned,
        userId: stranger.id,
        assignedBy: w.head.id,
      });
      const foreignDraft = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: null,
        createdBy: w.head.id,
        status: 'DRAFT',
      });
      const deleted = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
        deletedAt: args.ctx.clock.now(),
        deletedBy: args.user.id,
        deleteReason: 'Тест',
      });
      const mine = route(args, args.identity);
      const attempts: [string, Response][] = [
        [
          'not my candidate',
          await route(
            args,
            stranger.identity,
          )({ candidateId: w.candidateId, vacancyId: w.vacancyId }),
        ],
        [
          'candidate of another vertical',
          await route(
            args,
            outsider.identity,
          )({ candidateId: w.candidateId, vacancyId: cryptoVacancy }),
        ],
        [
          'vacancy of another vertical',
          await mine({ candidateId: w.candidateId, vacancyId: cryptoVacancy }),
        ],
        [
          'vacancy assigned to someone else',
          await mine({ candidateId: w.candidateId, vacancyId: assigned }),
        ],
        [
          "someone else's draft",
          await mine({ candidateId: w.candidateId, vacancyId: foreignDraft }),
        ],
        [
          'deleted candidate',
          await mine({ candidateId: deleted, vacancyId: w.vacancyId }),
        ],
        [
          'unknown candidate',
          await mine({ candidateId: randomUUID(), vacancyId: w.vacancyId }),
        ],
        [
          'unknown vacancy',
          await mine({ candidateId: w.candidateId, vacancyId: randomUUID() }),
        ],
      ];
      const bodies = new Set<string>();
      for (const [label, response] of attempts) {
        expect(response.status, label).toBe(404);
        const { requestId, ...rest } = await problem(response);
        expect(requestId).toEqual(expect.any(String));
        bodies.add(JSON.stringify(rest));
      }
      expect(bodies.size).toBe(1);
      expect(await args.ctx.db.select().from(schema.application)).toHaveLength(
        0,
      );
    });
  });

  it('hides a candidate whose only link to the caller is a closed application he owns, and lets the candidate owner add it [story matrix own (owner or sourcer), VIS-02]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const colleague = await addUser(args, 'RECRUITER', w.verticalId);
      const colleagueCandidate = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: colleague.id,
      });
      const now = args.ctx.clock.now();
      await args.ctx.db.insert(schema.application).values({
        candidateId: colleagueCandidate,
        vacancyId: w.vacancyId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        stage: 'WITHDRAWN',
        maxStageReached: 2,
        ownerId: args.user.id,
        sourcerId: colleague.id,
        sourceType: 'DIRECT',
        stageEnteredAt: now,
        lastActivityAt: now,
        closedAt: now,
      });
      const second = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: await addPosition(args, w.verticalId, w.head.id),
        createdBy: w.head.id,
      });
      const mine = route(args, args.identity);

      const hidden = await mine({
        candidateId: colleagueCandidate,
        vacancyId: second,
      });
      const unknown = await mine({
        candidateId: randomUUID(),
        vacancyId: second,
      });
      expect(hidden.status).toBe(404);
      expect(unknown.status).toBe(404);
      const { requestId: hiddenId, ...hiddenBody } = await problem(hidden);
      const { requestId: unknownId, ...unknownBody } = await problem(unknown);
      expect(hiddenId).toEqual(expect.any(String));
      expect(unknownId).toEqual(expect.any(String));
      expect(hiddenBody).toEqual(unknownBody);
      expect(
        await args.ctx.db
          .select({ id: schema.application.id })
          .from(schema.application)
          .where(
            and(
              eq(schema.application.candidateId, colleagueCandidate),
              eq(schema.application.vacancyId, second),
            ),
          ),
      ).toHaveLength(0);

      const ownedCandidate = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: colleague.id,
        ownerId: args.user.id,
      });
      const owned = await mine({
        candidateId: ownedCandidate,
        vacancyId: second,
      });
      expect(owned.status).toBe(201);
      expect(await owned.json()).toMatchObject({
        sourcerId: colleague.id,
        ownerId: colleague.id,
      });
    });
  });

  it('refuses a vacancy that is not OPEN with 409 VACANCY_NOT_OPEN, a draft only for its author [D142]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const head = route(args, w.head.identity);
      const body = (vacancyId: string) => ({
        candidateId: w.candidateId,
        vacancyId,
      });
      for (const status of ['ON_HOLD', 'FILLED', 'CANCELLED'] as const) {
        const vacancyId = await addVacancy(args, {
          verticalId: w.verticalId,
          positionId: await addPosition(args, w.verticalId, w.head.id),
          createdBy: w.head.id,
          status,
        });
        const response = await head(body(vacancyId));
        expect(response.status, status).toBe(409);
        expect((await problem(response)).code).toBe('VACANCY_NOT_OPEN');
      }
      const own = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: null,
        createdBy: args.user.id,
        status: 'DRAFT',
      });
      const draft = await route(args, args.identity)(body(own));
      expect(draft.status).toBe(409);
      expect((await problem(draft)).code).toBe('VACANCY_NOT_OPEN');
      expect((await head(body(own))).status).toBe(404);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
      expect(await counts(args, w.vacancyId)).toEqual({});
    });
  });

  it('refuses a vacancy of another vertical with 409 CANDIDATE_VERTICAL_MISMATCH [CAND-06]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const crypto = await addVertical(args);
      await args.ctx.db.insert(schema.userRole).values({
        userId: w.head.id,
        role: 'HEAD_RECRUITER',
        verticalId: crypto,
      });
      const vacancyId = await addVacancy(args, {
        verticalId: crypto,
        positionId: await addPosition(args, crypto, w.head.id),
        createdBy: w.head.id,
      });
      const response = await route(
        args,
        w.head.identity,
      )({ candidateId: w.candidateId, vacancyId });
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe(
        'CANDIDATE_VERTICAL_MISMATCH',
      );
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
    });
  });

  it('allows one active application per candidate and position, names the vacancy only when readable, frees the slot when the application ends [ROUTE-06]', async () => {
    await privileged.run(async (args) => {
      const w = await world(args);
      const mine = route(args, args.identity);
      const sibling = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: w.positionId,
        createdBy: w.head.id,
      });
      const hiddenSibling = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: w.positionId,
        createdBy: w.head.id,
      });
      const unreadable = await addUser(args, 'RECRUITER', w.verticalId);
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: hiddenSibling,
        userId: unreadable.id,
        assignedBy: w.head.id,
      });
      const first = (await (
        await mine({ candidateId: w.candidateId, vacancyId: w.vacancyId })
      ).json()) as Created;

      for (const vacancyId of [w.vacancyId, sibling]) {
        const refused = await mine({ candidateId: w.candidateId, vacancyId });
        expect(refused.status).toBe(409);
        expect(await problem(refused)).toMatchObject({
          code: 'ACTIVE_APPLICATION_IN_GROUP',
          details: { vacancyId: w.vacancyId },
        });
      }

      const other = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
      });
      await args.ctx.db.insert(schema.application).values({
        candidateId: other,
        vacancyId: hiddenSibling,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        sourceType: 'DIRECT',
        stageEnteredAt: args.ctx.clock.now(),
        lastActivityAt: args.ctx.clock.now(),
      });
      const blind = await mine({ candidateId: other, vacancyId: sibling });
      expect(blind.status).toBe(409);
      const blindBody = await problem(blind);
      expect(blindBody.code).toBe('ACTIVE_APPLICATION_IN_GROUP');
      expect(blindBody.details).toBeUndefined();

      await args.ctx.db
        .update(schema.application)
        .set({
          stage: 'REJECTED',
          closedAt: args.ctx.clock.now(),
          closedReasonCode: 'OTHER',
        })
        .where(eq(schema.application.id, first.id));
      const again = await mine({
        candidateId: w.candidateId,
        vacancyId: sibling,
      });
      expect(again.status).toBe(201);
      expect(await counts(args, sibling)).toEqual({ NEW: 1 });
    });
  });

  it('backs the group guard with the partial unique index, mapped to a domain error [ROUTE-06]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const now = args.ctx.clock.now();
      const values = {
        candidateId: w.candidateId,
        vacancyId: w.vacancyId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        sourceType: 'DIRECT' as const,
        stageEnteredAt: now,
        lastActivityAt: now,
      };
      await args.ctx.db.transaction((tx) => insertApplication(tx, values));
      await expect(
        args.ctx.db.transaction((tx) => insertApplication(tx, values)),
      ).rejects.toBeInstanceOf(ActiveApplicationInGroupError);
    });
  });

  it('picks the owner: sourcer, else candidate owner, else the named eligible recruiter [D142, D148, ADR-021 decision 12]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const verticalId = w.verticalId;
      const head = route(args, w.head.identity);
      const vacancy = async () =>
        addVacancy(args, {
          verticalId,
          positionId: await addPosition(args, verticalId, w.head.id),
          createdBy: w.head.id,
        });
      const body = async (candidateId: string, extra = {}) => ({
        candidateId,
        vacancyId: await vacancy(),
        ...extra,
      });

      const deactivated = await addUser(args, 'RECRUITER', verticalId, {
        active: false,
      });
      const successor = await addUser(args, 'RECRUITER', verticalId);
      const orphan = await addCandidate(args, {
        verticalId,
        sourcerId: deactivated.id,
        ownerId: successor.id,
      });
      const viaOwner = await head(await body(orphan));
      expect(viaOwner.status).toBe(201);
      expect(await viaOwner.json()).toMatchObject({
        ownerId: successor.id,
        sourcerId: deactivated.id,
      });

      const unreachable = await addCandidate(args, {
        verticalId,
        sourcerId: deactivated.id,
        ownerId: deactivated.id,
      });
      const missing = await head(await body(unreachable));
      expect(missing.status).toBe(400);
      expect(await problem(missing)).toMatchObject({
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'body.ownerId', code: 'required' }],
      });

      const named = await addUser(args, 'HEAD_RECRUITER', verticalId);
      const picked = await head(await body(unreachable, { ownerId: named.id }));
      expect(picked.status).toBe(201);
      expect(await picked.json()).toMatchObject({
        ownerId: named.id,
        sourcerId: deactivated.id,
      });

      const pending = await addUser(args, 'RECRUITER', verticalId, {
        activated: false,
      });
      const hr = await addUser(args, 'HR', verticalId);
      const crypto = await addVertical(args);
      const foreign = await addUser(args, 'RECRUITER', crypto);
      const inactive = await addUser(args, 'RECRUITER', verticalId, {
        active: false,
      });
      for (const user of [
        pending,
        hr,
        foreign,
        inactive,
        { id: randomUUID() },
      ]) {
        const refused = await head(
          await body(unreachable, { ownerId: user.id }),
        );
        expect(refused.status).toBe(400);
        expect(await problem(refused)).toMatchObject({
          code: 'OWNER_NOT_ELIGIBLE',
          errors: [{ path: 'body.ownerId', code: 'not_eligible' }],
        });
      }

      const plain = await addCandidate(args, {
        verticalId,
        sourcerId: args.user.id,
      });
      const redundant = await head(await body(plain, { ownerId: named.id }));
      expect(redundant.status).toBe(400);
      expect(await problem(redundant)).toMatchObject({
        errors: [{ path: 'body.ownerId', code: 'not_allowed' }],
      });
      expect(await applicationsOf(args, plain)).toHaveLength(0);
    });
  });

  it('rejects client-set stage, source, sourcer and malformed ids before any lookup [strict body]', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const mine = route(args, args.identity);
      const base = { candidateId: w.candidateId, vacancyId: w.vacancyId };
      for (const extra of [
        { stage: 'POLYGRAPH' },
        { sourceType: 'ROUTED' },
        { sourcerId: args.user.id },
      ]) {
        const response = await mine({ ...base, ...extra });
        expect(response.status, JSON.stringify(extra)).toBe(400);
        expect(await problem(response)).toMatchObject({
          errors: [{ path: 'body', code: 'unrecognized_keys' }],
        });
      }
      expect((await mine({ vacancyId: w.vacancyId })).status).toBe(400);
      expect(
        (await mine({ candidateId: 'not-a-uuid', vacancyId: w.vacancyId }))
          .status,
      ).toBe(400);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
    });
  });

  it('replays by Idempotency-Key into one application, refuses a reused key with another body and a missing key, and does not keep a key of a refused request', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const mine = route(args, args.identity);
      const body = { candidateId: w.candidateId, vacancyId: w.vacancyId };
      const key = randomUUID();
      const first = (await (await mine(body, key)).json()) as Created;
      const replay = await mine(body, key);
      expect(replay.status).toBe(201);
      expect(((await replay.json()) as Created).id).toBe(first.id);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(1);
      expect(await counts(args, w.vacancyId)).toEqual({ NEW: 1 });
      const events = await args.ctx.db
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, first.id));
      expect(events).toHaveLength(1);

      const reused = await mine(
        {
          ...body,
          vacancyId: await addVacancy(args, {
            verticalId: w.verticalId,
            positionId: await addPosition(args, w.verticalId, w.head.id),
            createdBy: w.head.id,
          }),
        },
        key,
      );
      expect(reused.status).toBe(409);
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect((await mine(body, null)).status).toBe(400);

      const onHold = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: await addPosition(args, w.verticalId, w.head.id),
        createdBy: w.head.id,
        status: 'ON_HOLD',
      });
      const second = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
      });
      const retryKey = randomUUID();
      const head = route(args, w.head.identity);
      expect(
        (await head({ candidateId: second, vacancyId: onHold }, retryKey))
          .status,
      ).toBe(409);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'OPEN' })
        .where(eq(schema.vacancy.id, onHold));
      const retried = await head(
        { candidateId: second, vacancyId: onHold },
        retryKey,
      );
      expect(retried.status).toBe(201);
    });
  });
});
