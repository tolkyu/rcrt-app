import { randomUUID } from 'node:crypto';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DeleteVacancyInput } from '../../lib/schemas/vacancy-delete';
import * as schema from '../../server/db/schema';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import {
  insertApplication,
  moveApplicationRows,
} from '../../server/repositories/application';
import { startScreening } from '../../server/services/application-transition-screening';
import { undoApplicationClose } from '../../server/services/application-undo';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import { changeVacancyStatus } from '../../server/services/vacancy-status';
import { setVacancyTeamLead } from '../../server/services/vacancy-team-lead-set';
import { FakeAuthServer } from '../support/auth-fakes';
import {
  adminDb,
  clock,
  closeCommitted,
  committedWorld,
  now,
  runtimeDb,
} from '../support/committed-world';
import { signIn, type Signed } from '../support/signed-in';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { connectTestDatabase, testDatabaseUrls } from './database';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let provider: FakeAuthServer;
const providerSql = connectTestDatabase(testDatabaseUrls().migration);
beforeAll(async () => {
  jwks = await startJwksFixture();
  provider = new FakeAuthServer(jwks, providerSql, clock.now);
});
afterAll(async () => {
  try {
    await provider.cleanup();
  } finally {
    await Promise.all([jwks.stop(), providerSql.end(), closeCommitted()]);
  }
});

type World = Awaited<ReturnType<typeof committedWorld>>;
type Application = typeof schema.application.$inferSelect;
type Decision =
  DeleteVacancyInput['applications'][number]['decision'] extends infer D
    ? D
    : never;

async function addUser(
  role:
    'ADMIN' | 'HEAD_RECRUITER' | 'RECRUITER' | 'TEAM_LEAD' | 'HEAD_HR' | 'HR',
  verticalId: string | null,
) {
  const id = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id,
    authUserId: randomUUID(),
    email: `${id}@fixture.test`,
    fullName: `Користувач ${role}`,
    activatedAt: now,
  });
  await adminDb
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  return id;
}

async function setup() {
  const world = await committedWorld();
  const head = await signIn(provider, world.headId);
  const [source, target] = [await world.addVacancy(), await world.addVacancy()];
  return { world, head, source, target };
}

async function add(
  world: World,
  vacancyId: string,
  stage: Application['stage'] = 'NEW',
  overrides: Partial<typeof schema.application.$inferInsert> = {},
) {
  const row = await world.addApplication(await world.addCandidate(), vacancyId);
  if (stage === 'NEW' && Object.keys(overrides).length === 0) return row;
  const rank = { NEW: 1, IN_WORK: 2, SUBMITTED_TO_TL: 3 };
  const closed = stage === 'REJECTED' || stage === 'WITHDRAWN';
  const [updated] = await adminDb
    .update(schema.application)
    .set({
      stage,
      maxStageReached: rank[stage as keyof typeof rank] ?? 2,
      ...(closed ? { closedAt: now } : {}),
      ...(stage === 'REJECTED' ? { closedReasonCode: 'DUPLICATE' } : {}),
      ...overrides,
    })
    .where(eq(schema.application.id, row.id))
    .returning();
  await recount(vacancyId);
  return updated!;
}

async function recount(vacancyId: string) {
  await adminDb
    .delete(schema.vacancyStageCount)
    .where(eq(schema.vacancyStageCount.vacancyId, vacancyId));
  await adminDb.execute(sql`
    insert into app.vacancy_stage_count (vacancy_id, stage, count)
    select vacancy_id, stage, count(*)::integer from app.application
    where vacancy_id = ${vacancyId} and deleted_at is null
    group by vacancy_id, stage`);
}

const screening = (applicationId: string, userId: string) =>
  adminDb.insert(schema.interview).values({
    applicationId,
    kind: 'SCREENING',
    status: 'SCHEDULED',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    scheduledAt: now,
    interviewerId: userId,
    createdBy: userId,
  });

const screeningsOf = (applicationId: string) =>
  adminDb
    .select()
    .from(schema.interview)
    .where(eq(schema.interview.applicationId, applicationId));

const rowOf = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

const vacancyOf = async (id: string) =>
  (
    await adminDb.select().from(schema.vacancy).where(eq(schema.vacancy.id, id))
  )[0]!;

const rowsOf = (vacancyId: string) =>
  adminDb
    .select()
    .from(schema.application)
    .where(eq(schema.application.vacancyId, vacancyId));

const countersOf = async (vacancyId: string) =>
  Object.fromEntries(
    (
      await adminDb
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId))
    )
      .filter((row) => row.count !== 0)
      .map((row) => [row.stage, row.count]),
  );

const expectCounters = async (vacancyId: string) => {
  const expected: Record<string, number> = {};
  for (const row of await rowsOf(vacancyId))
    expected[row.stage] = (expected[row.stage] ?? 0) + 1;
  expect(await countersOf(vacancyId)).toEqual(expected);
};

const eventsOf = (applicationId: string) =>
  adminDb
    .select()
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.applicationId, applicationId))
    .orderBy(asc(schema.entityEvent.id));

const move = (targetVacancyId: string): Decision => ({
  action: 'MOVE',
  targetVacancyId,
});

async function bodyFor(
  actor: Signed,
  vacancyId: string,
  decide: (applicationId: string) => Decision,
): Promise<DeleteVacancyInput> {
  const preview = await previewVacancyDelete(actor(), vacancyId);
  const listed = (decidable: boolean) =>
    preview.applications.filter((item) => item.decidable === decidable);
  return {
    expectedVersion: preview.vacancyVersion,
    baseline: preview.baseline,
    applications: listed(true).map((item) => ({
      applicationId: item.id,
      expectedVersion: item.version,
      decision: decide(item.id),
    })),
    readOnlyApplications: listed(false).map((item) => ({
      applicationId: item.id,
      expectedVersion: item.version,
    })),
  };
}

const remove = (
  actor: Signed,
  vacancyId: string,
  body: DeleteVacancyInput,
  key: string = randomUUID(),
) => deleteVacancy(actor(), vacancyId, body, key);

const snapshot = async (vacancyIds: string[]) => ({
  rows: await adminDb
    .select()
    .from(schema.application)
    .where(inArray(schema.application.vacancyId, vacancyIds))
    .orderBy(asc(schema.application.id)),
  vacancies: await adminDb
    .select()
    .from(schema.vacancy)
    .where(inArray(schema.vacancy.id, vacancyIds))
    .orderBy(asc(schema.vacancy.id)),
  counters: await Promise.all(vacancyIds.map(countersOf)),
  events: (
    await adminDb
      .select({ id: schema.entityEvent.id })
      .from(schema.entityEvent)
      .where(inArray(schema.entityEvent.vacancyId, vacancyIds))
  ).length,
});

describe('moving applications on vacancy delete [STORY-ARCH-03-2, D152, D194 Q10, D196]', () => {
  it('moves NEW and IN_WORK applications: stage, owner and screening kept, both counters, events, change feed, closed rows stay', async () => {
    const { world, head, source, target } = await setup();
    const lead = await addUser('TEAM_LEAD', world.verticalId);
    await adminDb
      .update(schema.vacancy)
      .set({ teamLeadId: lead })
      .where(eq(schema.vacancy.id, target));
    const fresh = await add(world, source);
    const working = await add(world, source, 'IN_WORK');
    const closed = await add(world, source, 'REJECTED');
    const resident = await add(world, target);
    await screening(working.id, world.recruiterId);
    const before = await rowOf(working.id);

    await remove(head, source, await bodyFor(head, source, () => move(target)));

    for (const [app, stage] of [
      [fresh, 'NEW'],
      [working, 'IN_WORK'],
    ] as const) {
      const row = await rowOf(app.id);
      expect(row).toMatchObject({
        vacancyId: target,
        teamLeadId: lead,
        stage,
        version: app.version + 1,
        ownerId: app.ownerId,
        sourcerId: app.sourcerId,
        closedAt: null,
      });
      expect(row.lastActivityAt).toEqual(now);
      const [candidate] = await adminDb
        .select()
        .from(schema.candidate)
        .where(eq(schema.candidate.id, row.candidateId));
      expect(candidate!.lastActivityAt).toEqual(now);
      const events = await eventsOf(app.id);
      expect(events.map(({ type }) => type)).toEqual([
        'application.vacancy_changed',
        'application.team_lead_changed',
      ]);
      expect(events[0]).toMatchObject({
        vacancyId: target,
        verticalId: world.verticalId,
        sensitivity: 'GENERAL',
        payload: { v: 1, fromVacancyId: source, toVacancyId: target },
      });
      expect(events[1]!.payload).toEqual({
        v: 1,
        from: null,
        to: lead,
        by: world.headId,
      });
      const audit = await adminDb
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, app.id));
      expect(audit).toMatchObject([
        {
          action: 'application.vacancy_changed',
          actorId: world.headId,
          before: { vacancyId: source, teamLeadId: null, version: app.version },
          after: {
            vacancyId: target,
            teamLeadId: lead,
            version: app.version + 1,
          },
        },
      ]);
      const feed = await adminDb
        .select()
        .from(schema.changeFeed)
        .where(eq(schema.changeFeed.entityId, app.id));
      expect(feed.map(({ kind, verticalId }) => [kind, verticalId])).toEqual([
        ['vacancy_changed', world.verticalId],
      ]);
    }
    expect(await rowOf(working.id)).toMatchObject({
      stageEnteredAt: before.stageEnteredAt,
      maxStageReached: 2,
    });
    expect(await screeningsOf(working.id)).toMatchObject([
      { status: 'SCHEDULED', meetUrl: 'https://meet.google.com/abc-defg-hij' },
    ]);
    expect(await rowOf(closed.id)).toMatchObject({
      vacancyId: source,
      version: closed.version,
    });
    expect(await rowOf(resident.id)).toMatchObject({ version: 1 });
    expect((await vacancyOf(source)).deletedAt).not.toBeNull();
    expect(await countersOf(source)).toEqual({ REJECTED: 1 });
    expect(await countersOf(target)).toEqual({ NEW: 2, IN_WORK: 1 });
  });

  it.each([
    ['the same', 'same', 'same', []],
    ['another', 'other', 'other', ['application.team_lead_changed']],
    ['no', 'same', 'none', []],
  ] as const)(
    'takes the Team Lead of the target: %s Team Lead',
    async (_label, _from, to, extra) => {
      const { world, head, source, target } = await setup();
      const first = await addUser('TEAM_LEAD', world.verticalId);
      const second = await addUser('TEAM_LEAD', world.verticalId);
      const next = { same: first, other: second, none: null }[to];
      await adminDb
        .update(schema.vacancy)
        .set({ teamLeadId: next })
        .where(eq(schema.vacancy.id, target));
      const app = await add(world, source, 'NEW', { teamLeadId: first });
      await remove(
        head,
        source,
        await bodyFor(head, source, () => move(target)),
      );
      expect((await rowOf(app.id)).teamLeadId).toBe(next);
      expect((await eventsOf(app.id)).map(({ type }) => type)).toEqual([
        'application.vacancy_changed',
        ...extra,
      ]);
    },
  );

  it('mixes move, pool and reject: an IN_WORK close records the stage it came from and cancels the screening', async () => {
    const { world, head, source, target } = await setup();
    const moved = await add(world, source);
    const pooled = await add(world, source, 'IN_WORK');
    const rejected = await add(world, source, 'IN_WORK');
    for (const app of [pooled, rejected])
      await screening(app.id, world.recruiterId);
    await remove(
      head,
      source,
      await bodyFor(head, source, (id) =>
        id === moved.id
          ? move(target)
          : id === pooled.id
            ? { action: 'POOL' }
            : { action: 'REJECT', reasonCode: 'DUPLICATE' },
      ),
    );
    for (const [app, reason] of [
      [pooled, 'VACANCY_DELETED'],
      [rejected, 'DUPLICATE'],
    ] as const) {
      expect(await rowOf(app.id)).toMatchObject({
        vacancyId: source,
        stage: 'REJECTED',
        closedFromStage: 'IN_WORK',
        closedReasonCode: reason,
      });
      expect(await screeningsOf(app.id)).toMatchObject([
        { status: 'CANCELLED' },
      ]);
      const events = await eventsOf(app.id);
      expect(events.map(({ type }) => type)).toEqual([
        'application.stage_changed',
      ]);
      expect(events[0]!.payload).toMatchObject({
        from: 'IN_WORK',
        to: 'REJECTED',
      });
    }
    expect(await countersOf(source)).toEqual({ REJECTED: 2 });
    expect(await countersOf(target)).toEqual({ NEW: 1 });

    await expect(
      undoApplicationClose(
        head(),
        rejected.id,
        { expectedVersion: (await rowOf(rejected.id)).version },
        randomUUID(),
      ),
    ).rejects.toMatchObject({ status: 409, code: 'VACANCY_NOT_OPEN' });
  });

  it.each([
    ['an active SUBMITTED_TO_TL application', 'SUBMITTED_TO_TL', {}],
    [
      'a closed application that reached the Team Lead',
      'REJECTED',
      {
        maxStageReached: 3,
      },
    ],
  ] as const)(
    'blocks the preview and the delete for %s',
    async (_label, stage, overrides) => {
      const { world, head, source, target } = await setup();
      await add(world, source);
      const body = await bodyFor(head, source, () => move(target));
      await add(world, source, stage, overrides);
      const before = await snapshot([source, target]);
      for (const attempt of [
        () => previewVacancyDelete(head(), source),
        () => remove(head, source, body),
      ])
        await expect(attempt()).rejects.toMatchObject({
          status: 409,
          code: 'VACANCY_HAS_ACTIVE_APPLICATIONS',
        });
      expect(await snapshot([source, target])).toEqual(before);
    },
  );

  it.each([
    ['itself', 400, 'invalid_target'],
    ['a vacancy of another position', 400, 'invalid_target'],
    ['an unknown id', 400, 'unknown_vacancy'],
    ['a vacancy of another vertical', 400, 'unknown_vacancy'],
  ] as const)(
    'refuses %s as a target and writes nothing',
    async (kind, status, code) => {
      const { world, head, source, target } = await setup();
      await add(world, source);
      const other = await committedWorld();
      let chosen = source as string;
      if (kind === 'a vacancy of another position') {
        const positionId = randomUUID();
        await adminDb.insert(schema.position).values({
          id: positionId,
          verticalId: world.verticalId,
          name: `Дизайнер ${positionId}`,
          nameKey: `designer-${positionId}`,
          createdBy: world.headId,
        });
        await adminDb
          .update(schema.vacancy)
          .set({ positionId })
          .where(eq(schema.vacancy.id, target));
        chosen = target;
      }
      if (kind === 'an unknown id') chosen = randomUUID();
      if (kind === 'a vacancy of another vertical')
        chosen = await other.addVacancy();
      const body = await bodyFor(head, source, () => move(chosen));
      const before = await snapshot([source, target]);
      await expect(remove(head, source, body)).rejects.toMatchObject({
        status,
        errors: [
          { path: 'body.applications.0.decision.targetVacancyId', code },
        ],
      });
      expect(await snapshot([source, target])).toEqual(before);
    },
  );

  it.each([
    ['ON_HOLD', { status: 'ON_HOLD' }],
    ['FILLED', { status: 'FILLED', closedAt: now }],
    ['CANCELLED', { status: 'CANCELLED', closedAt: now, cancelledAt: now }],
    ['deleted', 'deleted'],
  ] as const)(
    'answers 409 VACANCY_NOT_OPEN for a %s target and writes nothing',
    async (_label, change) => {
      const { world, head, source, target } = await setup();
      await add(world, source);
      const body = await bodyFor(head, source, () => move(target));
      await adminDb
        .update(schema.vacancy)
        .set(
          change === 'deleted'
            ? {
                deletedAt: now,
                deletedBy: world.headId,
                deleteReason: 'vacancy_deleted',
              }
            : change,
        )
        .where(eq(schema.vacancy.id, target));
      const before = await snapshot([source, target]);
      await expect(remove(head, source, body)).rejects.toMatchObject({
        status: 409,
        code: 'VACANCY_NOT_OPEN',
      });
      expect(await snapshot([source, target])).toEqual(before);
    },
  );

  it('lists only OPEN targets of the same position and vertical, ordered by number, with their Team Lead', async () => {
    const { world, head, source, target } = await setup();
    const lead = await addUser('TEAM_LEAD', world.verticalId);
    const second = await world.addVacancy();
    const held = await world.addVacancy();
    await adminDb
      .update(schema.vacancy)
      .set({ teamLeadId: lead })
      .where(eq(schema.vacancy.id, second));
    await adminDb
      .update(schema.vacancy)
      .set({ status: 'ON_HOLD' })
      .where(eq(schema.vacancy.id, held));
    const { moveTargets } = await previewVacancyDelete(head(), source);
    expect(moveTargets.map(({ id }) => id)).toEqual([target, second]);
    expect(moveTargets[0]).toEqual({
      id: target,
      number: expect.stringMatching(/^V-\d{4,}$/),
      title: 'Медіабаєр — Facebook',
      teamLead: null,
    });
    expect(moveTargets[1]!.teamLead).toEqual({
      id: lead,
      fullName: 'Користувач TEAM_LEAD',
    });
  });

  it('allows an Admin and refuses a Team Lead and the Head Recruiter of another vertical', async () => {
    const { world, head, source, target } = await setup();
    await add(world, source);
    const body = await bodyFor(head, source, () => move(target));
    const other = await committedWorld();
    const lead = await addUser('TEAM_LEAD', world.verticalId);
    await adminDb
      .update(schema.vacancy)
      .set({ teamLeadId: lead })
      .where(eq(schema.vacancy.id, source));
    await expect(
      remove(await signIn(provider, lead), source, body),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      remove(await signIn(provider, other.headId), source, body),
    ).rejects.toMatchObject({ status: 404 });
    const admin = await signIn(provider, await addUser('ADMIN', null), 'aal2');
    await expect(
      remove(admin, source, await bodyFor(admin, source, () => move(target))),
    ).resolves.toEqual({ id: source });
  });

  it('lets a Recruiter move his NEW applications only to a vacancy he may add to, and never with IN_WORK', async () => {
    const { world, source, target } = await setup();
    const foreign = await world.addVacancy();
    const own = await add(world, source);
    await adminDb.insert(schema.vacancyRecruiter).values(
      [source, target].map((vacancyId) => ({
        vacancyId,
        userId: world.recruiterId,
        assignedBy: world.headId,
      })),
    );
    const colleague = await addUser('RECRUITER', world.verticalId);
    await adminDb.insert(schema.vacancyRecruiter).values({
      vacancyId: foreign,
      userId: colleague,
      assignedBy: world.headId,
    });
    await add(world, foreign);
    const recruiter = await signIn(provider, world.recruiterId);
    await adminDb
      .update(schema.vacancy)
      .set({ createdBy: world.recruiterId })
      .where(eq(schema.vacancy.id, source));
    const { moveTargets } = await previewVacancyDelete(recruiter(), source);
    expect(moveTargets.map(({ id }) => id)).toEqual([target]);

    await expect(
      remove(
        recruiter,
        source,
        await bodyFor(recruiter, source, () => move(foreign)),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect((await rowOf(own.id)).vacancyId).toBe(source);

    const allowed = await bodyFor(recruiter, source, () => move(target));
    await adminDb
      .update(schema.application)
      .set({ stage: 'IN_WORK', maxStageReached: 2 })
      .where(eq(schema.application.id, own.id));
    await expect(remove(recruiter, source, allowed)).rejects.toMatchObject({
      status: 403,
    });
    await adminDb
      .update(schema.application)
      .set({ stage: 'NEW', maxStageReached: 1 })
      .where(eq(schema.application.id, own.id));
    await expect(remove(recruiter, source, allowed)).resolves.toEqual({
      id: source,
    });
    expect((await rowOf(own.id)).vacancyId).toBe(target);
  });

  it('replays the same key and body without a second write and refuses another body', async () => {
    const { world, head, source, target } = await setup();
    const app = await add(world, source);
    const body = await bodyFor(head, source, () => move(target));
    const key = randomUUID();
    await remove(head, source, body, key);
    await expect(remove(head, source, body, key)).resolves.toEqual({
      id: source,
    });
    expect((await rowOf(app.id)).version).toBe(2);
    expect(await eventsOf(app.id)).toHaveLength(1);
    expect(await countersOf(target)).toEqual({ NEW: 1 });
    await expect(
      remove(head, source, { ...body, expectedVersion: 9 }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('refuses a move from a preview that is older than a change of the application', async () => {
    const { world, head, source, target } = await setup();
    const app = await add(world, source);
    const body = await bodyFor(head, source, () => move(target));
    await adminDb
      .update(schema.application)
      .set({ version: app.version + 1 })
      .where(eq(schema.application.id, app.id));
    await expect(remove(head, source, body)).rejects.toMatchObject({
      code: 'STALE_STATE',
    });
    expect((await rowOf(app.id)).vacancyId).toBe(source);
  });

  it('rolls back everything on counter drift', async () => {
    const { world, head, source, target } = await setup();
    await add(world, source);
    const body = await bodyFor(head, source, () => move(target));
    await adminDb
      .update(schema.vacancyStageCount)
      .set({ count: 0 })
      .where(eq(schema.vacancyStageCount.vacancyId, source));
    const before = await snapshot([source, target]);
    await expect(remove(head, source, body)).rejects.toThrow(
      'STAGE_COUNT_DRIFT',
    );
    expect(await snapshot([source, target])).toEqual(before);
  });

  it('maps a move that collides with the group index to the domain error', async () => {
    const { world, source, target } = await setup();
    const app = await add(world, source);
    const closed = await add(world, target, 'REJECTED', {
      candidateId: app.candidateId,
    });
    await expect(
      insertApplication(adminDb, {
        ...closed,
        id: randomUUID(),
        stage: 'NEW',
        closedAt: null,
        closedReasonCode: null,
      }),
    ).rejects.toThrow('ACTIVE_APPLICATION_IN_GROUP');
    await expect(
      moveApplicationRows(adminDb, {
        ids: [app.id],
        vacancyId: target,
        teamLeadId: null,
        now,
        bonus: null,
      }),
    ).resolves.toMatchObject([{ vacancyId: target }]);
  });
});

describe('live updates of a vacancy delete [ADR-007, PERF-03]', () => {
  const feedOf = async (ids: string[]) =>
    (
      await adminDb
        .select()
        .from(schema.changeFeed)
        .where(inArray(schema.changeFeed.entityId, ids))
    )
      .map((row) => ({
        entityType: row.entityType,
        entityId: row.entityId,
        kind: row.kind,
        verticalId: row.verticalId,
        userId: row.userId,
      }))
      .sort((a, b) => a.entityId.localeCompare(b.entityId));

  async function mixed() {
    const context = await setup();
    const { world, head, source, target } = context;
    const moved = await add(world, source);
    const pooled = await add(world, source, 'IN_WORK');
    const rejected = await add(world, source);
    const body = await bodyFor(head, source, (id) =>
      id === moved.id
        ? move(target)
        : id === pooled.id
          ? { action: 'POOL' }
          : { action: 'REJECT', reasonCode: 'DUPLICATE' },
    );
    const ids = [source, target, moved.id, pooled.id, rejected.id];
    return { ...context, body, ids, moved, pooled, rejected };
  }

  it('publishes the vacancy once and every closed and moved application once, also after a replay', async () => {
    const { world, head, source, body, ids, moved, pooled, rejected } =
      await mixed();
    const earlier = await feedOf(ids);
    const key = randomUUID();
    await remove(head, source, body, key);
    await remove(head, source, body, key);

    const row = (entityType: string, entityId: string, kind: string) => ({
      entityType,
      entityId,
      kind,
      verticalId: world.verticalId,
      userId: null,
    });
    expect(earlier).toEqual([]);
    expect(await feedOf(ids)).toEqual(
      [
        row('vacancy', source, 'updated'),
        row('application', moved.id, 'vacancy_changed'),
        row('application', pooled.id, 'stage_changed'),
        row('application', rejected.id, 'stage_changed'),
      ].sort((a, b) => a.entityId.localeCompare(b.entityId)),
    );
  });

  it('publishes nothing for a refused delete', async () => {
    const { head, source, body, ids } = await mixed();
    await expect(
      remove(head, source, {
        ...body,
        expectedVersion: body.expectedVersion + 1,
      }),
    ).rejects.toMatchObject({ code: 'STALE_STATE' });
    expect(await feedOf(ids)).toEqual([]);
  });

  it('publishes nothing when the transaction rolls back after the delete', async () => {
    const { head, source, body, ids } = await mixed();
    const abort = new Error('abort');
    await expect(
      runtimeDb.transaction(async (tx) => {
        await deleteVacancy(head(tx), source, body, randomUUID());
        throw abort;
      }),
    ).rejects.toBe(abort);
    expect(await feedOf(ids)).toEqual([]);
    expect((await vacancyOf(source)).deletedAt).toBeNull();
  });
});

describe('targets and history outside the reader’s scope [ADR-024 §19.1, §19.2]', () => {
  async function recruiterSetup() {
    const context = await setup();
    const { world, source } = context;
    await add(world, source);
    await adminDb
      .update(schema.vacancy)
      .set({ createdBy: world.recruiterId })
      .where(eq(schema.vacancy.id, source));
    await adminDb.insert(schema.vacancyRecruiter).values({
      vacancyId: source,
      userId: world.recruiterId,
      assignedBy: world.headId,
    });
    const recruiter = await signIn(provider, world.recruiterId);
    return { ...context, recruiter };
  }

  it('answers an unreadable vacancy and a foreign draft exactly like an unknown id', async () => {
    const { world, source, recruiter } = await recruiterSetup();
    const colleague = await addUser('RECRUITER', world.verticalId);
    const unreadable = await world.addVacancy();
    await adminDb.insert(schema.vacancyRecruiter).values({
      vacancyId: unreadable,
      userId: colleague,
      assignedBy: world.headId,
    });
    const draft = randomUUID();
    await adminDb.insert(schema.vacancy).values({
      id: draft,
      title: 'Чужа чернетка',
      verticalId: world.verticalId,
      positionId: world.positionId,
      createdBy: colleague,
      recruiterInitiated: true,
      status: 'DRAFT',
    });
    const before = await snapshot([source, unreadable, draft]);
    const answers = [];
    for (const chosen of [randomUUID(), unreadable, draft]) {
      const body = await bodyFor(recruiter, source, () => move(chosen));
      const error = await remove(recruiter, source, body).catch(
        (thrown: unknown) => thrown,
      );
      expect(error).toMatchObject({ status: 400 });
      answers.push((error as { errors: unknown }).errors);
    }
    expect(answers[0]).toEqual([
      {
        path: 'body.applications.0.decision.targetVacancyId',
        code: 'unknown_vacancy',
      },
    ]);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect(await snapshot([source, unreadable, draft])).toEqual(before);
  });

  it('never offers another position, another vertical or a deleted vacancy', async () => {
    const { world, head, source, target } = await setup();
    const otherPosition = await world.addVacancy();
    const deleted = await world.addVacancy();
    const foreign = await (await committedWorld()).addVacancy();
    const positionId = randomUUID();
    await adminDb.insert(schema.position).values({
      id: positionId,
      verticalId: world.verticalId,
      name: `Дизайнер ${positionId}`,
      nameKey: `designer-${positionId}`,
      createdBy: world.headId,
    });
    await adminDb
      .update(schema.vacancy)
      .set({ positionId })
      .where(eq(schema.vacancy.id, otherPosition));
    await adminDb
      .update(schema.vacancy)
      .set({
        deletedAt: now,
        deletedBy: world.headId,
        deleteReason: 'vacancy_deleted',
      })
      .where(eq(schema.vacancy.id, deleted));
    const admin = await signIn(provider, await addUser('ADMIN', null), 'aal2');
    for (const actor of [head, admin]) {
      const { moveTargets } = await previewVacancyDelete(actor(), source);
      const offered = moveTargets.map(({ id }) => id);
      expect(offered).toContain(target);
      for (const hidden of [otherPosition, deleted, foreign, source])
        expect(offered).not.toContain(hidden);
    }
  });

  it('gives a reader of neither vacancy of a move no number at all', async () => {
    const { world, head, source, target } = await setup();
    const colleague = await addUser('RECRUITER', world.verticalId);
    const third = await world.addVacancy();
    await adminDb.insert(schema.vacancyRecruiter).values(
      [source, target].map((vacancyId) => ({
        vacancyId,
        userId: colleague,
        assignedBy: world.headId,
      })),
    );
    const app = await add(world, source);
    await remove(head, source, await bodyFor(head, source, () => move(target)));
    await remove(head, target, await bodyFor(head, target, () => move(third)));
    const viewer = await signIn(provider, world.recruiterId);
    const page = await getCandidateHistory(viewer(), app.candidateId, {
      filter: 'stages',
    });
    const moves = page.items.filter(
      ({ type }) => type === 'application.vacancy_changed',
    );
    expect(moves).toHaveLength(2);
    expect(moves).toContainEqual(
      expect.objectContaining({ data: { from: null, to: null } }),
    );
    expect(JSON.stringify(moves)).not.toContain(source);
  });

  it.each(['HEAD_HR', 'HR'] as const)(
    'gives %s the numbers of the vacancies of the vertical and nothing else',
    async (role) => {
      const { world, head, source, target } = await setup();
      const app = await add(world, source);
      await remove(
        head,
        source,
        await bodyFor(head, source, () => move(target)),
      );
      await adminDb
        .update(schema.application)
        .set({ stage: 'POLYGRAPH', maxStageReached: 5 })
        .where(eq(schema.application.id, app.id));
      const viewer = await signIn(
        provider,
        await addUser(role, world.verticalId),
        role === 'HR' ? 'aal1' : 'aal2',
      );
      const expected = {
        from: formatVacancyNumber((await vacancyOf(source)).publicNo),
        to: formatVacancyNumber((await vacancyOf(target)).publicNo),
      };
      const pages = [
        await getCandidateHistory(viewer(), app.candidateId, {
          filter: 'stages',
        }),
        await listVacancyHistoryPage(viewer(), target, {}),
      ];
      for (const page of pages) {
        const event = page.items.find(
          ({ type }) => type === 'application.vacancy_changed',
        );
        expect(event).toMatchObject({ data: expected });
        expect(JSON.stringify(event)).not.toContain(source);
      }
    },
  );
});

describe('history of a moved application [ADR-024 §19.1]', () => {
  const numberOf = async (vacancyId: string) =>
    formatVacancyNumber((await vacancyOf(vacancyId)).publicNo);

  it('shows each reader only the numbers of the vacancies he may read, never ids or titles', async () => {
    const { world, head, source, target } = await setup();
    const lead = await addUser('TEAM_LEAD', world.verticalId);
    const colleague = await addUser('RECRUITER', world.verticalId);
    const admin = await addUser('ADMIN', null);
    await adminDb
      .update(schema.vacancy)
      .set({ teamLeadId: lead })
      .where(eq(schema.vacancy.id, target));
    await adminDb.insert(schema.vacancyRecruiter).values([
      { vacancyId: source, userId: colleague, assignedBy: world.headId },
      {
        vacancyId: target,
        userId: world.recruiterId,
        assignedBy: world.headId,
      },
    ]);
    await adminDb
      .update(schema.vacancy)
      .set({ title: 'Прихована назва джерела' })
      .where(eq(schema.vacancy.id, source));
    const app = await add(world, source);
    await remove(head, source, await bodyFor(head, source, () => move(target)));
    const [from, to] = [await numberOf(source), await numberOf(target)];

    for (const [userId, expected] of [
      [world.headId, { from, to }],
      [admin, { from, to }],
      [world.recruiterId, { from: null, to }],
    ] as const) {
      const viewer = await signIn(
        provider,
        userId,
        userId === admin ? 'aal2' : 'aal1',
      );
      const candidateHistory = await getCandidateHistory(
        viewer(),
        app.candidateId,
        { filter: 'stages' },
      );
      const vacancyHistory = await listVacancyHistoryPage(viewer(), target, {});
      for (const page of [candidateHistory, vacancyHistory]) {
        const event = page.items.find(
          ({ type }) => type === 'application.vacancy_changed',
        );
        expect(event).toMatchObject({ data: expected });
        const json = JSON.stringify(event);
        for (const hidden of [source, target, 'Прихована'])
          expect(json).not.toContain(hidden);
      }
    }
    const teamLead = await signIn(provider, lead);
    await expect(
      getCandidateHistory(teamLead(), app.candidateId, { filter: 'stages' }),
    ).rejects.toMatchObject({ status: 404 });
    const seenByLead = await listVacancyHistoryPage(teamLead(), target, {});
    expect(seenByLead.items.map(({ type }) => type)).not.toContain(
      'application.vacancy_changed',
    );
    await expect(
      listVacancyHistoryPage(head(), source, {}),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('moving applications on separate connections [ADR-024 §19.5]', () => {
  const settledStatuses = (results: PromiseSettledResult<unknown>[]) => {
    for (const result of results)
      if (result.status === 'rejected')
        expect([404, 409]).toContain(
          (result.reason as { status?: number }).status,
        );
  };

  it('A into B against B into A: one wins, no deadlock, counters equal the rows', async () => {
    const world = await committedWorld();
    const head = await signIn(provider, world.headId);
    for (let round = 0; round < 8; round++) {
      const [a, b] = [await world.addVacancy(), await world.addVacancy()];
      await add(world, a);
      await add(world, b);
      const [intoB, intoA] = [
        await bodyFor(head, a, () => move(b)),
        await bodyFor(head, b, () => move(a)),
      ];
      const results = await Promise.allSettled([
        remove(head, a, intoB),
        remove(head, b, intoA),
      ]);
      settledStatuses(results);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      await expectCounters(a);
      await expectCounters(b);
    }
  });

  it('serialises with a transition on the target without a deadlock', async () => {
    const world = await committedWorld();
    const head = await signIn(provider, world.headId);
    for (let round = 0; round < 8; round++) {
      const [source, target] = [
        await world.addVacancy(),
        await world.addVacancy(),
      ];
      await add(world, source);
      const resident = await add(world, target);
      const body = await bodyFor(head, source, () => move(target));
      const results = await Promise.allSettled([
        remove(head, source, body),
        startScreening(
          head(),
          resident.id,
          { expectedVersion: 1, scheduledAt: now.toISOString() },
          randomUUID(),
        ),
      ]);
      expect(results.map(({ status }) => status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
      expect(await countersOf(target)).toEqual({ NEW: 1, IN_WORK: 1 });
    }
  });

  it('either moves before the target is held or answers VACANCY_NOT_OPEN', async () => {
    const world = await committedWorld();
    const head = await signIn(provider, world.headId);
    for (let round = 0; round < 6; round++) {
      const [source, target] = [
        await world.addVacancy(),
        await world.addVacancy(),
      ];
      const app = await add(world, source);
      const body = await bodyFor(head, source, () => move(target));
      const [removed, held] = await Promise.allSettled([
        remove(head, source, body),
        changeVacancyStatus(head(), target, {
          action: 'HOLD',
          expectedVersion: 1,
        }),
      ]);
      expect(held!.status).toBe('fulfilled');
      if (removed!.status === 'rejected') {
        expect(removed!.reason).toMatchObject({ code: 'VACANCY_NOT_OPEN' });
        expect((await rowOf(app.id)).vacancyId).toBe(source);
      } else expect((await rowOf(app.id)).vacancyId).toBe(target);
      await expectCounters(source);
      await expectCounters(target);
    }
  });

  it('leaves a moved application with the final Team Lead of the target under a concurrent Team Lead change', async () => {
    const world = await committedWorld();
    const head = await signIn(provider, world.headId);
    const lead = await addUser('TEAM_LEAD', world.verticalId);
    for (let round = 0; round < 6; round++) {
      const [source, target] = [
        await world.addVacancy(),
        await world.addVacancy(),
      ];
      const app = await add(world, source);
      const body = await bodyFor(head, source, () => move(target));
      const results = await Promise.allSettled([
        remove(head, source, body),
        setVacancyTeamLead(head(), target, {
          teamLeadId: lead,
          expectedVersion: 1,
        }),
      ]);
      expect(results.map(({ status }) => status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
      expect(await rowOf(app.id)).toMatchObject({
        vacancyId: target,
        teamLeadId: lead,
      });
    }
  });
});

describe('volume and plans [ADR-024 §19.7]', () => {
  const BULK = 500;

  async function bulk(world: World, vacancyId: string, count: number) {
    await adminDb.execute(sql`
      with added as (
        insert into app.candidate (full_name, search_name, vertical_id, sourcer_id, owner_id, sourcer_since, last_activity_at, created_by)
        select 'Кандидат ' || n, 'кандидат ' || n, ${world.verticalId}::uuid, ${world.recruiterId}::uuid, ${world.recruiterId}::uuid, ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz, ${world.recruiterId}::uuid
        from generate_series(1, ${count}::int) n returning id
      )
      insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, created_by)
      select id, ${vacancyId}::uuid, ${world.verticalId}::uuid, ${world.positionId}::uuid, ${world.recruiterId}::uuid, ${world.recruiterId}::uuid, 'DIRECT', ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz, ${world.recruiterId}::uuid from added`);
    await recount(vacancyId);
  }

  it.each(['MOVE', 'POOL'] as const)(
    `deletes a vacancy with ${BULK} applications (%s) in one request`,
    async (action) => {
      const { world, head, source, target } = await setup();
      await bulk(world, source, BULK);
      const body = await bodyFor(head, source, () =>
        action === 'MOVE' ? move(target) : { action },
      );
      const started = performance.now();
      await remove(head, source, body);
      const elapsed = performance.now() - started;
      process.stdout.write(
        `delete ${action} of ${BULK} applications: ${Math.round(elapsed)} ms\n`,
      );
      expect(elapsed).toBeLessThan(30_000);
      expect(await countersOf(action === 'MOVE' ? target : source)).toEqual(
        action === 'MOVE' ? { NEW: BULK } : { REJECTED: BULK },
      );
    },
  );

  it('refuses more than the limit with VACANCY_DELETE_TOO_MANY and writes nothing', async () => {
    const { world, head, source, target } = await setup();
    await bulk(world, source, BULK + 1);
    const body = await bodyFor(head, source, () => move(target));
    await expect(remove(head, source, body)).rejects.toMatchObject({
      status: 409,
      code: 'VACANCY_DELETE_TOO_MANY',
    });
    expect((await vacancyOf(source)).deletedAt).toBeNull();
    expect(await countersOf(source)).toEqual({ NEW: BULK + 1 });
  });

  it('refuses an oversized decision list before it looks at the reasons', async () => {
    const { head, source } = await setup();
    const { expectedVersion, baseline } = await bodyFor(head, source, () => ({
      action: 'POOL',
    }));
    await expect(
      remove(head, source, {
        expectedVersion,
        baseline,
        readOnlyApplications: [],
        applications: Array.from({ length: BULK + 1 }, () => ({
          applicationId: randomUUID(),
          expectedVersion: 1,
          decision: { action: 'REJECT', reasonCode: 'NOT_A_REASON' },
        })),
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'VACANCY_DELETE_TOO_MANY',
    });
    expect((await vacancyOf(source)).deletedAt).toBeNull();
  });
});
