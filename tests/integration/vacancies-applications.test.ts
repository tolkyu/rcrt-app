import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  vacancyApplicationPageSchema,
  vacancyApplicationQuerySchema,
  vacancyStageCountsSchema,
} from '../../lib/schemas/vacancy-application';
import {
  buildAuthContext,
  type RoleDefinitions,
  type AuthAssurance,
} from '../../server/authz/context';
import type { UserId, Stage } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { insertProbations } from '../../server/repositories/probation';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { userHasOpenVacancyWork } from '../../server/repositories/open-work';
import { deactivateUser } from '../../server/services/user-activation';
import {
  getVacancyStageCounts,
  listVacancyApplicationPage,
} from '../../server/services/vacancy-application';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const writerClient = connectTestDatabase(urls.migration);
const runtime = postgres(urls.runtime, { max: 2, prepare: false });
const db = drizzle(runtime, { schema });
const writer = drizzle(writerClient, { schema });
const now = new Date('2026-12-12T12:00:00Z');
let world: VacancyWorld;
const candidateIds: string[] = [];
const applicationIds: string[] = [];
const historicalOwnerIds: string[] = [];
const rows = new Map<string, string>();
type Name = keyof VacancyWorld['users'];
function isUserId(value: string): value is UserId {
  return z.uuid().safeParse(value).success;
}
function user(value: string): UserId {
  if (!isUserId(value)) throw Error('Invalid fixture user');
  return value;
}
function context(
  name: Name,
  aal: AuthAssurance = 'aal2',
  definitions?: RoleDefinitions,
  role?: string,
): RequestContext {
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    auth: buildAuthContext(
      {
        userId: user(world.users[name]),
        roles: role
          ? [{ role, verticalId: world.verticals.v1 }]
          : world.roles[name],
        aal,
        timezone: 'Europe/Kyiv',
      },
      definitions,
    ),
    db,
    clock: fixedClock(now),
  };
}
async function add(
  label: string,
  stage: Stage,
  options: {
    vacancyId?: string;
    owner?: Name;
    max?: number;
    candidate?: Partial<typeof schema.candidate.$inferInsert>;
    application?: Partial<typeof schema.application.$inferInsert>;
  } = {},
) {
  const candidateId = randomUUID(),
    id = randomUUID();
  const owner = world.users[options.owner ?? 'recA'];
  await writer.insert(schema.candidate).values({
    id: candidateId,
    verticalId: world.verticals.v1,
    fullName: 'Private fixture ' + label,
    email: 'fixture@example.test',
    sourcerId: owner,
    ownerId: owner,
    sourcerSince: now,
    lastActivityAt: now,
    ...options.candidate,
  });
  candidateIds.push(candidateId);
  const active = ['NEW', 'SUBMITTED_TO_TL', 'POLYGRAPH', 'PROBATION'].includes(
    stage,
  );
  await writer.insert(schema.application).values({
    id,
    candidateId,
    vacancyId: options.vacancyId ?? world.v.assignedOpen,
    verticalId: world.verticals.v1,
    positionId: world.positions.p1,
    teamLeadId: world.users.tlA,
    ownerId: owner,
    sourcerId: owner,
    sourceType: 'DIRECT',
    stage,
    maxStageReached:
      options.max ??
      new Map<Stage, number>([
        ['NEW', 1],
        ['SUBMITTED_TO_TL', 3],
        ['POLYGRAPH', 5],
        ['PROBATION', 7],
        ['PROBATION_PASSED', 8],
      ]).get(stage) ??
      5,
    closedAt: active ? null : now,
    stageEnteredAt: new Date('2026-11-08T12:00:00Z'),
    lastActivityAt: now,
    ...options.application,
  });
  applicationIds.push(id);
  rows.set(label, id);
  if (stage === 'PROBATION')
    await insertProbations(writer, [
      {
        id: randomUUID(),
        applicationId: id,
        startDate: '2026-11-08',
        probationDays: 90,
        createdBy: owner,
      },
    ]);
  return { id, candidateId };
}
beforeAll(async () => {
  world = await createVacancyWorld(admin);
  await add('mine', 'NEW');
  await add('other', 'NEW', { owner: 'recB' });
  await add('submitted', 'SUBMITTED_TO_TL', { owner: 'recB' });
  await add('poly', 'POLYGRAPH', { owner: 'recB' });
  await add('probation', 'PROBATION');
  const transferred = await add('transferred', 'WITHDRAWN');
  await add('passed', 'PROBATION_PASSED');
  await add('failed', 'PROBATION_FAILED', { owner: 'recB', max: 7 });
  const deleted = await add('deleted', 'WITHDRAWN');
  await writer
    .update(schema.candidate)
    .set({
      deletedAt: now,
      deletedBy: world.users.admin,
      deleteReason: 'Fixture removal',
    })
    .where(eq(schema.candidate.id, deleted.candidateId));
  const purged = await add('purged', 'WITHDRAWN');
  await writer
    .update(schema.candidate)
    .set({ purgedAt: now, fullName: null, email: null })
    .where(eq(schema.candidate.id, purged.candidateId));
  const merged = await add('merged', 'WITHDRAWN');
  await writer
    .update(schema.candidate)
    .set({ mergedIntoId: transferred.candidateId })
    .where(eq(schema.candidate.id, merged.candidateId));
  await writer
    .update(schema.candidate)
    .set({ verticalId: world.verticals.v2 })
    .where(eq(schema.candidate.id, transferred.candidateId));
  await add('deletedApplication', 'NEW', {
    application: {
      deletedAt: now,
      deletedBy: world.users.admin,
      deleteReason: 'Fixture',
    },
  });
  await recountStageCounts(writer);
});
afterAll(async () => {
  if (world) {
    await admin`delete from app.vacancy_stage_count where vacancy_id in ${admin(Object.values(world.v))}`;
    if (applicationIds.length) {
      await admin.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`delete from app.probation where application_id in ${tx(applicationIds)}`;
      });
      await admin`delete from app.application where id in ${admin(applicationIds)}`;
    }
    if (candidateIds.length) {
      await admin`update app.candidate set merged_into_id=null where id in ${admin(candidateIds)}`;
      await admin`delete from app.candidate where id in ${admin(candidateIds)}`;
    }
    if (historicalOwnerIds.length)
      await admin`delete from app.user_role where user_id in ${admin(historicalOwnerIds)}`;
    await world.cleanup();
  }
  await Promise.all([runtime.end(), admin.end(), writerClient.end()]);
});
const labels = (values: readonly string[]) =>
  values.map((value) => rows.get(value)).sort();
async function all(ctx: RequestContext, vacancyId = world.v.assignedOpen) {
  const active = await listVacancyApplicationPage(ctx, vacancyId, {
    state: 'active',
  });
  const closed = await listVacancyApplicationPage(ctx, vacancyId, {
    state: 'closed',
  });
  const counts = await getVacancyStageCounts(ctx, vacancyId);
  vacancyApplicationPageSchema.parse(active);
  vacancyApplicationPageSchema.parse(closed);
  vacancyStageCountsSchema.parse(counts);
  expect(active.items.length).toBe(
    counts.stages.reduce((sum, row) => sum + row.count, 0),
  );
  expect(closed.items.length).toBe(counts.closed);
  expect(Object.keys(counts).sort()).toEqual(['closed', 'stages']);
  for (const row of [...active.items, ...closed.items]) {
    expect(Object.keys(row.candidate).sort()).toEqual([
      'fullName',
      'id',
      'number',
    ]);
    expect(JSON.stringify(row)).not.toContain('fixture@example.test');
  }
  return [...active.items, ...closed.items];
}
describe('native vacancy application scope and counts', () => {
  it.each([
    [
      'admin',
      [
        'mine',
        'other',
        'submitted',
        'poly',
        'probation',
        'transferred',
        'passed',
        'failed',
        'deleted',
        'purged',
        'merged',
      ],
    ],
    [
      'head',
      [
        'mine',
        'other',
        'submitted',
        'poly',
        'probation',
        'transferred',
        'passed',
        'failed',
        'deleted',
        'purged',
        'merged',
      ],
    ],
    [
      'recA',
      [
        'mine',
        'probation',
        'transferred',
        'passed',
        'deleted',
        'purged',
        'merged',
      ],
    ],
    ['recB', ['other', 'submitted', 'poly', 'failed']],
    [
      'hr',
      [
        'poly',
        'probation',
        'transferred',
        'passed',
        'failed',
        'deleted',
        'purged',
        'merged',
      ],
    ],
    [
      'tlA',
      [
        'submitted',
        'poly',
        'probation',
        'transferred',
        'passed',
        'failed',
        'deleted',
        'purged',
        'merged',
      ],
    ],
  ] satisfies readonly (readonly [Name, readonly string[]])[])(
    '%s has row/count parity with actual scope',
    async (name, expected) => {
      expect((await all(context(name))).map((row) => row.id).sort()).toEqual(
        labels(expected),
      );
    },
  );
  it('Head Recruiter stage counts equal the listed rows of each stage', async () => {
    const ctx = context('head');
    const [counts, page] = await Promise.all([
      getVacancyStageCounts(ctx, world.v.assignedOpen),
      listVacancyApplicationPage(ctx, world.v.assignedOpen, {
        state: 'active',
      }),
    ]);
    expect(page.nextCursor).toBeNull();
    expect(counts.stages.map(({ stage, count }) => [stage, count])).toEqual(
      ACTIVE_APPLICATION_STAGES.map((stage) => [
        stage,
        page.items.filter((item) => item.stage === stage).length,
      ]),
    );
    expect(counts.stages.map(({ count }) => count)).toEqual([
      2, 0, 1, 0, 1, 0, 1,
    ]);
  });
  it('Head HR retains the same reached-polygraph row/count floor', async () => {
    expect(
      (await all(context('hr', 'aal2', undefined, 'HEAD_HR')))
        .map((row) => row.id)
        .sort(),
    ).toEqual(
      labels([
        'poly',
        'probation',
        'transferred',
        'passed',
        'failed',
        'deleted',
        'purged',
        'merged',
      ]),
    );
  });
  it('custom stage floor remains live scoped despite forged stored counts', async () => {
    const definitions: RoleDefinitions = {
      'custom:reader': [
        { permission: 'vacancy.read', scope: { kind: 'VERTICAL' } },
        {
          permission: 'application.read',
          scope: { kind: 'VERTICAL_FROM_STAGE', stage: 'POLYGRAPH' },
        },
      ],
    };
    await admin`update app.vacancy_stage_count set count=999 where vacancy_id=${world.v.assignedOpen}`;
    try {
      expect(
        (await all(context('recA', 'aal2', definitions, 'custom:reader')))
          .map((row) => row.id)
          .sort(),
      ).toEqual(
        labels([
          'poly',
          'probation',
          'transferred',
          'passed',
          'failed',
          'deleted',
          'purged',
          'merged',
        ]),
      );
    } finally {
      await recountStageCounts(writer);
    }
  });
  it('masks removed identities, denies transferred card links, retains owner activity and probation', async () => {
    const result = await all(context('recA'));
    for (const label of ['deleted', 'purged', 'merged'])
      expect(
        result.find((row) => row.id === rows.get(label))?.candidate,
      ).toMatchObject({ id: null, fullName: null });
    expect(
      result.find((row) => row.id === rows.get('transferred'))?.candidate,
    ).toMatchObject({ id: null, fullName: 'Private fixture transferred' });
    const prob = result.find((row) => row.id === rows.get('probation'));
    expect(prob?.probation).toEqual({
      day: 35,
      length: 90,
      daysLeft: 55,
      phase: 'RUNNING',
    });
    const historicalOwnerId = randomUUID();
    const actorId = randomUUID();
    await writer.insert(schema.appUser).values([
      {
        id: historicalOwnerId,
        email: `${historicalOwnerId}@fixture.test`,
        fullName: 'Historical owner',
        activatedAt: now,
      },
      {
        id: actorId,
        email: `${actorId}@fixture.test`,
        fullName: 'Historical administrator',
        activatedAt: now,
      },
    ]);
    await writer.insert(schema.userRole).values([
      {
        userId: historicalOwnerId,
        role: 'RECRUITER',
        verticalId: world.verticals.v1,
      },
      { userId: actorId, role: 'ADMIN', verticalId: null },
    ]);
    historicalOwnerIds.push(historicalOwnerId);
    const vacancyId = await world.addVacancy({}, []);
    const historical = await add('inactiveHistory', 'NEW', {
      vacancyId,
      candidate: { ownerId: historicalOwnerId, sourcerId: historicalOwnerId },
      application: { ownerId: historicalOwnerId, sourcerId: historicalOwnerId },
    });
    await writer
      .update(schema.application)
      .set({
        stage: 'WITHDRAWN',
        closedAt: now,
        closedBy: historicalOwnerId,
        stageEnteredAt: now,
        lastActivityAt: now,
      })
      .where(eq(schema.application.id, historical.id));
    expect(await userHasOpenVacancyWork(db, historicalOwnerId)).toBe(false);
    expect(
      await admin`select id from app.application where owner_id=${historicalOwnerId} and deleted_at is null and closed_at is null`,
    ).toHaveLength(0);
    const [owner] = await writer
      .select({ version: schema.appUser.version })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, historicalOwnerId));
    if (!owner) throw new Error('Missing historical owner');
    const actor: RequestContext = {
      ...context('admin'),
      auth: buildAuthContext({
        userId: user(actorId),
        roles: [{ role: 'ADMIN', verticalId: null }],
        aal: 'aal2',
        timezone: 'Europe/Kyiv',
      }),
    };
    const unexpectedExternalAuth = () => {
      throw new Error('Unexpected external auth edge for local fixture');
    };
    await expect(
      deactivateUser(
        {
          createClient: unexpectedExternalAuth,
          admin: unexpectedExternalAuth,
          verifyIdentity: unexpectedExternalAuth,
          sendEmail: unexpectedExternalAuth,
          appUrl: unexpectedExternalAuth,
          rateLimitSecret: unexpectedExternalAuth,
          googleEnabled: unexpectedExternalAuth,
        },
        actor,
        historicalOwnerId,
        { expectedVersion: owner.version },
      ),
    ).resolves.toEqual({ version: owner.version + 1, status: 'DEACTIVATED' });
    const page = await listVacancyApplicationPage(context('admin'), vacancyId, {
      state: 'closed',
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.id).toBe(historical.id);
    expect(page.items[0]?.owner).toMatchObject({
      id: historicalOwnerId,
      isActive: false,
    });
    const [storedOwner] = await writer
      .select({
        isActive: schema.appUser.isActive,
        deactivatedAt: schema.appUser.deactivatedAt,
        deactivatedBy: schema.appUser.deactivatedBy,
      })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, historicalOwnerId));
    expect(storedOwner).toEqual({
      isActive: false,
      deactivatedAt: now,
      deactivatedBy: actorId,
    });
    expect(
      (await all(context('admin'))).find((row) => row.id === rows.get('other'))
        ?.owner.isActive,
    ).toBe(true);
  });
  it.each(['finance', 'recC', 'tlB'] satisfies Name[])(
    '%s receives exact parent refusal without counts',
    async (name) => {
      for (const read of [
        () => getVacancyStageCounts(context(name), world.v.assignedOpen),
        () =>
          listVacancyApplicationPage(context(name), world.v.assignedOpen, {
            state: 'active',
            cursor: 'bad',
          }),
      ])
        await expect(read()).rejects.toMatchObject({
          status: 404,
          code: 'NOT_FOUND',
        });
    },
  );
  it('deleted, private draft and foreign parents refuse before cursor validation; MFA stays exact', async () => {
    for (const id of [
      world.v.deleted,
      world.v.draft,
      world.v.otherAssigned,
      randomUUID(),
    ]) {
      await expect(
        listVacancyApplicationPage(context('recA'), id, {
          state: 'active',
          cursor: 'bad',
        }),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        getVacancyStageCounts(context('recA'), id),
      ).rejects.toMatchObject({ status: 404 });
    }
    for (const read of [
      () =>
        getVacancyStageCounts(context('admin', 'aal1'), world.v.assignedOpen),
      () =>
        listVacancyApplicationPage(
          context('admin', 'aal1'),
          world.v.assignedOpen,
          { state: 'active' },
        ),
    ])
      await expect(read()).rejects.toMatchObject({
        status: 401,
        code: 'MFA_REQUIRED',
      });
  });
  it('D53 admits the owner, never a sourcer alone, and lists only owned/sourced applications', async () => {
    const vacancyId = world.v.recruiterInitiated;
    await add('sourceOnly', 'NEW', {
      vacancyId,
      owner: 'recB',
      application: { sourcerId: world.users.recA },
    });
    await expect(
      getVacancyStageCounts(context('recA'), vacancyId),
    ).rejects.toMatchObject({ status: 404 });
    await add('d53Owner', 'WITHDRAWN', { vacancyId });
    const result = await all(context('recA'), vacancyId);
    expect(result.map((row) => row.id).sort()).toEqual(
      labels(['sourceOnly', 'd53Owner']),
    );
  });
});
describe('native exact cursor paging', () => {
  it('walks all 27 microsecond rows and UUID ties with no gap; rejects changed context', async () => {
    const vacancyId = await world.addVacancy({}, [world.users.recA]);
    const ids: string[] = [];
    for (let n = 1; n <= 27; n++) {
      const row = await add('precision' + n, 'NEW', { vacancyId });
      ids.push(row.id);
      await admin`update app.application set last_activity_at=case when ${n}::int<=26 then timestamptz '2026-12-12T12:00:00.123000Z'+(1000-${n}::int)*interval '1 microsecond' else timestamptz '2026-12-12T12:00:00.123000Z'-interval '1 microsecond' end where id=${row.id}::uuid`;
    }
    const ctx = context('recA');
    const page = await listVacancyApplicationPage(ctx, vacancyId, {
      state: 'active',
    });
    expect(page.items.map((row) => row.id)).toEqual(ids.slice(0, 25));
    expect(page.nextCursor).not.toBeNull();
    const second = await listVacancyApplicationPage(ctx, vacancyId, {
      state: 'active',
      cursor: page.nextCursor ?? undefined,
    });
    expect(second.items.map((row) => row.id)).toEqual(ids.slice(25));
    expect(second.nextCursor).toBeNull();
    expect(
      new Set([...page.items, ...second.items].map((row) => row.id)).size,
    ).toBe(27);
    for (const [other, id, state] of [
      [context('admin'), vacancyId, 'active'],
      [ctx, world.v.assignedOpen, 'active'],
      [ctx, vacancyId, 'closed'],
      [
        { ...ctx, auth: { ...context('head').auth, userId: ctx.auth.userId } },
        vacancyId,
        'active',
      ],
    ] satisfies readonly (readonly [
      RequestContext,
      string,
      'active' | 'closed',
    ])[]) {
      await expect(
        listVacancyApplicationPage(other, id, {
          state,
          cursor: page.nextCursor ?? undefined,
        }),
      ).rejects.toMatchObject({ status: 400 });
    }
    await admin`update app.application set last_activity_at=timestamptz '2026-12-12T12:00:00.123975Z' where vacancy_id=${vacancyId}`;
    const tied = await listVacancyApplicationPage(ctx, vacancyId, {
      state: 'active',
    });
    const tiedNext = await listVacancyApplicationPage(ctx, vacancyId, {
      state: 'active',
      cursor: tied.nextCursor ?? undefined,
    });
    expect([...tied.items, ...tiedNext.items].map((row) => row.id)).toEqual(
      [...ids].sort().reverse(),
    );
    expect(tiedNext.nextCursor).toBeNull();
  });
  it('query schema rejects extra contact search and malformed cursor parameters', () => {
    for (const query of [
      { q: 'contact' },
      { cursor: 'a'.repeat(161) },
      { state: 'all' },
      { cursor: 'x/y' },
    ])
      expect(vacancyApplicationQuerySchema.safeParse(query).success).toBe(
        false,
      );
  });
});
