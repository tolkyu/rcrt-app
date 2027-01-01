import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  statisticsOptionsSchema,
  statisticsQuerySchema,
} from '../../lib/schemas/statistics';
import { buildAuthContext } from '../../server/authz/context';
import { statisticsWhere } from '../../server/authz/statistics-scope';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import {
  creditedOwner,
  statisticsLiveWhere,
  statisticsTimestampWhere,
} from '../../server/repositories/statistics';
import {
  listStatisticsOptions,
  resolveStatisticsQuery,
} from '../../server/services/statistics';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;
let db: RequestContext['db'];
let world: VacancyWorld;
type Name = keyof VacancyWorld['users'];
type Roles = readonly { role: string; verticalId: string | null }[];
const apps: {
  id: string;
  candidateId: string;
  owner: Name;
  vertical: 'v1' | 'v2';
}[] = [];

function context(
  name: Name,
  roles = world.roles[name] as Roles,
  aal: 'aal1' | 'aal2' = 'aal2',
): RequestContext {
  return {
    db,
    auth: buildAuthContext({
      userId: world.users[name] as UserId,
      roles,
      aal,
      timezone: 'Europe/Kyiv',
    }),
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    clock: fixedClock(new Date('2026-12-29T10:00:00Z')),
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}

async function addApp(owner: Name, vertical: 'v1' | 'v2') {
  const id = randomUUID();
  const candidateId = randomUUID();
  const ownerId = world.users[owner];
  const now = new Date('2026-12-01T10:00:00Z');
  await db.insert(schema.candidate).values({
    id: candidateId,
    verticalId: world.verticals[vertical],
    fullName: `Кандидат ${id}`,
    sourcerId: ownerId,
    ownerId,
    sourcerSince: now,
    lastActivityAt: now,
  });
  await db.insert(schema.application).values({
    id,
    candidateId,
    vacancyId: vertical === 'v1' ? world.v.assignedOpen : world.v.otherAssigned,
    verticalId: world.verticals[vertical],
    positionId: world.positions[vertical === 'v1' ? 'p1' : 'p2'],
    teamLeadId: world.users[vertical === 'v1' ? 'tlA' : 'tlC'],
    stage: 'NEW',
    maxStageReached: 1,
    ownerId,
    sourcerId: world.users.recD,
    sourceType: 'DIRECT',
    createdAt: now,
    stageEnteredAt: now,
    lastActivityAt: now,
  });
  const row = { id, candidateId, owner, vertical };
  apps.push(row);
  return row;
}

beforeAll(async () => {
  database = await createTemporaryDatabase();
  client = postgres(database.source.DATABASE_URL, { max: 3, prepare: false });
  db = drizzle(client, { schema });
  world = await createVacancyWorld(database.admin);
  await db.insert(schema.userRole).values(
    Object.entries(world.roles).flatMap(([name, roles]) =>
      roles.map((role) => ({
        userId: world.users[name as Name],
        role: role.role,
        verticalId: role.verticalId,
      })),
    ),
  );
  await addApp('recA', 'v1');
  await addApp('recB', 'v1');
  await addApp('recC', 'v2');
}, 180_000);
afterAll(async () => {
  await client?.end();
  await database?.drop();
});

const ids = (rows: readonly { id: string }[]) =>
  rows.map((row) => row.id).sort();
const role = (role: string, vertical: 'v1' | 'v2') => ({
  role,
  verticalId: world.verticals[vertical],
});

describe('statistics options and filter authorization [STAT-09, VIS-02/03]', () => {
  it.each(['admin', 'finance'] as const)(
    '%s gets safe global filter options',
    async (name) => {
      const result = await listStatisticsOptions(context(name));
      expect(ids(result.verticals)).toEqual(
        Object.values(world.verticals).sort(),
      );
      expect(ids(result.recruiters)).toEqual(
        ['recA', 'recB', 'recC']
          .map((name) => world.users[name as Name])
          .sort(),
      );
      expect(ids(result.teamLeads)).toEqual(
        ['tlA', 'tlB', 'tlC'].map((name) => world.users[name as Name]).sort(),
      );
      expect(statisticsOptionsSchema.parse(result)).toEqual(result);
      expect(JSON.stringify(result)).not.toMatch(
        /candidateId|email|salary|vacancyId|Кандидат/,
      );
    },
  );
  it('limits the head to its vertical and positions and hides unrelated people', async () => {
    const result = await listStatisticsOptions(context('head'));
    expect(ids(result.verticals)).toEqual([world.verticals.v1]);
    expect(ids(result.positions)).toEqual([world.positions.p1]);
    expect(ids(result.recruiters)).toEqual(
      [world.users.recA, world.users.recB].sort(),
    );
    expect(ids(result.teamLeads)).toEqual(
      [world.users.tlA, world.users.tlB].sort(),
    );
  });
  it('shows own vertical options but no recruiter picker to a recruiter', async () => {
    const result = await listStatisticsOptions(context('recA'));
    expect(result.recruiters).toEqual([]);
    expect(ids(result.verticals)).toEqual([world.verticals.v1]);
    await expect(
      resolveStatisticsQuery(
        context('recA'),
        statisticsQuerySchema.parse({ recruiterId: world.users.recA }),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(
      resolveStatisticsQuery(
        context('recA'),
        statisticsQuerySchema.parse({ recruiterId: world.users.recB }),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
  it.each(['nobody', 'hr', 'tlA'] as const)(
    '%s is denied before reading options',
    async (name) => {
      await expect(listStatisticsOptions(context(name))).rejects.toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
    },
  );
  it('Head HR is denied and global aal1 gets MFA_REQUIRED', async () => {
    await expect(
      listStatisticsOptions(context('hr', [role('HEAD_HR', 'v1')])),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    for (const name of ['admin', 'finance'] as const)
      await expect(
        listStatisticsOptions(context(name, world.roles[name], 'aal1')),
      ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
  });
  it.each(['verticalId', 'positionId', 'recruiterId', 'teamLeadId'] as const)(
    'refuses a foreign %s',
    async (key) => {
      const foreign = {
        verticalId: world.verticals.v2,
        positionId: world.positions.p2,
        recruiterId: world.users.recC,
        teamLeadId: world.users.tlC,
      };
      await expect(
        resolveStatisticsQuery(
          context('head'),
          statisticsQuerySchema.parse({ [key]: foreign[key] }),
        ),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
      await expect(
        resolveStatisticsQuery(
          context('admin'),
          statisticsQuerySchema.parse({ [key]: randomUUID() }),
        ),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    },
  );
  it('validates filter combinations in the selected vertical', async () => {
    await expect(
      resolveStatisticsQuery(
        context('admin'),
        statisticsQuerySchema.parse({
          verticalId: world.verticals.v1,
          positionId: world.positions.p2,
        }),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const result = await resolveStatisticsQuery(
      context('head'),
      statisticsQuerySchema.parse({
        verticalId: world.verticals.v1,
        positionId: world.positions.p1,
        recruiterId: world.users.recA,
        teamLeadId: world.users.tlA,
      }),
    );
    expect(result.period).toEqual({
      from: '2026-12-01',
      to: '2026-12-29',
      previousFrom: '2026-11-01',
      previousTo: '2026-11-29',
    });
  });
  it('keeps GLOBAL/VERTICAL and OWN grants separate in mixed roles', async () => {
    const mixed = context('recA', [
      role('HEAD_RECRUITER', 'v1'),
      role('RECRUITER', 'v2'),
    ]);
    const result = await listStatisticsOptions(mixed);
    expect(ids(result.verticals)).toEqual(
      Object.values(world.verticals).sort(),
    );
    expect(ids(result.recruiters)).toEqual(
      [world.users.recA, world.users.recB].sort(),
    );
    await expect(
      resolveStatisticsQuery(
        mixed,
        statisticsQuerySchema.parse({ recruiterId: world.users.recC }),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const hrMixed = await listStatisticsOptions(
      context('recA', [role('HR', 'v1'), role('RECRUITER', 'v2')]),
    );
    expect(ids(hrMixed.verticals)).toEqual([world.verticals.v2]);
    expect(hrMixed.recruiters).toEqual([]);
    expect(
      ids(
        (
          await listStatisticsOptions(
            context('recA', [role('TEAM_LEAD', 'v2'), role('RECRUITER', 'v1')]),
          )
        ).verticals,
      ),
    ).toEqual([world.verticals.v1]);
  });
  it('drops a removed vertical role immediately', async () => {
    await expect(
      listStatisticsOptions(context('recA', [])),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('event-day scope and current truth [D319, ADR-033]', () => {
  async function credit(
    id: string,
    instant: string,
    kind: 'date' | 'instant' = 'instant',
  ) {
    const [row] = await db
      .select({
        owner: creditedOwner(
          kind === 'date'
            ? sql`${instant}::date`
            : sql`${instant}::timestamptz`,
          kind,
        ),
      })
      .from(schema.application)
      .where(eq(schema.application.id, id));
    return row!.owner;
  }
  async function reassignment(
    id: string,
    occurredAt: string,
    from: Name,
    to: Name,
  ) {
    await db.transaction(async (tx) => {
      await tx.insert(schema.entityEvent).values({
        occurredAt: new Date(occurredAt),
        actorKind: 'USER',
        actorId: world.users.admin,
        type: 'application.owner_reassigned',
        applicationId: id,
        subjectType: 'application',
        subjectId: id,
        payload: { v: 1, from: world.users[from], to: world.users[to] },
      });
      await tx
        .update(schema.application)
        .set({ ownerId: world.users[to] })
        .where(eq(schema.application.id, id));
    });
  }
  it('credits the final owner of the Kyiv event day across two moves and midnight', async () => {
    const app = await addApp('recA', 'v1');
    await reassignment(app.id, '2026-12-09T09:00:00Z', 'recA', 'recB');
    await reassignment(app.id, '2026-12-10T10:00:00Z', 'recB', 'recD');
    await reassignment(app.id, '2026-12-10T22:00:00Z', 'recD', 'recA');
    expect(await credit(app.id, '2026-12-08T12:00:00Z')).toBe(world.users.recA);
    expect(await credit(app.id, '2026-12-09T01:00:00Z')).toBe(world.users.recB);
    expect(await credit(app.id, '2026-12-10T01:00:00Z')).toBe(world.users.recD);
    expect(await credit(app.id, '2026-12-10', 'date')).toBe(world.users.recD);
    expect(await credit(app.id, '2026-12-11', 'date')).toBe(world.users.recA);
    const historic = (
      await listStatisticsOptions(context('head'))
    ).recruiters.find((row) => row.id === world.users.recD);
    expect(historic).toBeDefined();
  });
  it('uses deterministic event id for simultaneous reassignments and keeps inactive former owners', async () => {
    const app = await addApp('recA', 'v1');
    await reassignment(app.id, '2026-12-12T12:00:00Z', 'recA', 'recB');
    await reassignment(app.id, '2026-12-12T12:00:00Z', 'recB', 'recD');
    expect(await credit(app.id, '2026-12-11', 'date')).toBe(world.users.recA);
    expect(await credit(app.id, '2026-12-12', 'date')).toBe(world.users.recD);
    await db
      .update(schema.appUser)
      .set({ isActive: false, deactivatedAt: new Date('2026-12-20T10:00:00Z') })
      .where(eq(schema.appUser.id, world.users.recD));
    expect(
      (await listStatisticsOptions(context('head'))).recruiters.find(
        (row) => row.id === world.users.recD,
      )?.isActive,
    ).toBe(false);
  });
  it('scopes real SQL by event credit rather than sourcer or current card read access', async () => {
    const credit = creditedOwner(sql`${schema.application.createdAt}`);
    const found = await db
      .select({ id: schema.application.id })
      .from(schema.application)
      .innerJoin(
        schema.candidate,
        eq(schema.candidate.id, schema.application.candidateId),
      )
      .where(
        and(
          statisticsLiveWhere(),
          statisticsWhere(context('recB').auth, {
            verticalId: sql`${schema.application.verticalId}`,
            recruiterId: credit,
          }),
        ),
      );
    expect(ids(found)).toEqual([apps[1]!.id]);
  });
  it('drops deleted records, restores them, keeps purged records and surviving merged ids', async () => {
    const app = await addApp('recA', 'v1');
    const live = () =>
      db
        .select({ id: schema.application.id })
        .from(schema.application)
        .innerJoin(
          schema.candidate,
          eq(schema.candidate.id, schema.application.candidateId),
        )
        .where(and(eq(schema.application.id, app.id), statisticsLiveWhere()));
    await db
      .update(schema.candidate)
      .set({
        deletedAt: new Date('2026-12-20T10:00:00Z'),
        deletedBy: world.users.admin,
        deleteReason: 'Тест',
      })
      .where(eq(schema.candidate.id, app.candidateId));
    expect(await live()).toEqual([]);
    await db
      .update(schema.candidate)
      .set({ deletedAt: null, deletedBy: null, deleteReason: null })
      .where(eq(schema.candidate.id, app.candidateId));
    expect(await live()).toHaveLength(1);
    await database.admin`update app.candidate set deleted_at = '2026-12-20T10:00:00Z', deleted_by = ${world.users.admin}, delete_reason = 'Тест', purged_at = '2026-12-20T10:00:00Z', purged_by = ${world.users.admin}, full_name = null where id = ${app.candidateId}`;
    expect(await live()).toHaveLength(1);
    await drizzle(database.admin, { schema })
      .update(schema.application)
      .set({
        deletedAt: new Date('2026-12-20T10:00:00Z'),
        deletedBy: world.users.admin,
        deleteReason: 'Тест',
      })
      .where(eq(schema.application.id, app.id));
    expect(await live()).toEqual([]);
  });
  it.each([
    ['2026-10-25', '2026-10-24T21:00:00Z', '2026-10-25T22:00:00Z'],
    ['2027-03-28', '2027-03-27T22:00:00Z', '2027-03-28T21:00:00Z'],
  ])('uses half-open SQL bounds on the DST day %s', async (day, start, end) => {
    const [row] = await db
      .select({
        first: statisticsTimestampWhere(sql`${start}::timestamptz`, day, day),
        end: statisticsTimestampWhere(sql`${end}::timestamptz`, day, day),
      })
      .from(schema.application)
      .limit(1);
    expect(row).toEqual({ first: true, end: false });
  });
  it('migration creates the N1 covering columns', async () => {
    const rows =
      await database.admin`select indexdef from pg_indexes where schemaname = 'app' and indexname = 'statistics_application_added_idx'`;
    expect(rows[0]?.indexdef).toContain(
      'INCLUDE (candidate_id, vertical_id, owner_id)',
    );
  });
});
