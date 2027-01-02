import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import {
  statisticsQuerySchema,
  statisticsFunnelSchema,
} from '../../lib/schemas/statistics';
import { getStatisticsFunnel } from '../../server/services/statistics-funnel';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let pool: ReturnType<typeof postgres>;
let db: RequestContext['db'];
let world: VacancyWorld;
type Name = keyof VacancyWorld['users'];
type Roles = readonly { role: string; verticalId: string | null }[];
const rows: { id: string; candidateId: string }[] = [];
function context(
  name: Name,
  roles: Roles = world.roles[name],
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
const query = (input: Record<string, string | undefined> = {}) =>
  statisticsQuerySchema.parse(input);

async function add(
  owner: Name,
  vertical: 'v1' | 'v2',
  day: string,
  rank: number,
  candidateId = randomUUID(),
  routedFromApplicationId: string | null = null,
) {
  const id = randomUUID();
  const stamp = new Date(`${day}T10:00:00Z`);
  const admin = drizzle(database.admin, { schema });
  await admin
    .insert(schema.candidate)
    .values({
      id: candidateId,
      verticalId: world.verticals[vertical],
      ownerId: world.users[owner],
      sourcerId: world.users.recD,
      sourcerSince: stamp,
      lastActivityAt: stamp,
      fullName: 'Funnel fixture',
    })
    .onConflictDoNothing();
  await admin.insert(schema.application).values({
    id,
    candidateId,
    verticalId: world.verticals[vertical],
    vacancyId: vertical === 'v1' ? world.v.assignedOpen : world.v.otherAssigned,
    positionId: world.positions[vertical === 'v1' ? 'p1' : 'p2'],
    teamLeadId: world.users[vertical === 'v1' ? 'tlA' : 'tlC'],
    ownerId: world.users[owner],
    sourcerId: world.users.recD,
    sourceType: routedFromApplicationId ? 'ROUTED' : 'DIRECT',
    routedFromApplicationId,
    stage: routedFromApplicationId ? 'REJECTED' : 'NEW',
    closedAt: routedFromApplicationId ? stamp : null,
    closedReasonCode: routedFromApplicationId ? 'OTHER' : null,
    maxStageReached: rank,
    createdAt: stamp,
    stageEnteredAt: stamp,
    lastActivityAt: stamp,
  });
  rows.push({ id, candidateId });
  return { id, candidateId };
}
beforeAll(async () => {
  database = await createTemporaryDatabase();
  pool = postgres(database.source.DATABASE_URL, { max: 3, prepare: false });
  db = drizzle(pool, { schema });
  world = await createVacancyWorld(database.admin);
  await drizzle(database.admin, { schema })
    .insert(schema.userRole)
    .values({ userId: world.users.tlC, ...world.roles.tlC[0] });
  const first = await add('recA', 'v1', '2026-12-01', 3);
  await add('recA', 'v1', '2026-12-02', 6, first.candidateId, first.id);
  await add('recA', 'v1', '2026-12-03', 2);
  await add('recB', 'v1', '2026-12-04', 5);
  await add('recC', 'v2', '2026-12-05', 8);
  await add('recA', 'v1', '2026-11-20', 6);
  const routedOnlyOrigin = await add('recB', 'v1', '2025-12-01', 1);
  await add(
    'recB',
    'v1',
    '2026-12-06',
    8,
    routedOnlyOrigin.candidateId,
    routedOnlyOrigin.id,
  );
  await database.admin`insert into app.entity_event (occurred_at,actor_id,actor_kind,type,application_id,subject_type,subject_id,payload) values ('2026-12-15T10:00:00Z', ${world.users.admin},'USER','application.owner_reassigned',${first.id},'application',${first.id},${JSON.stringify({ v: 1, from: world.users.recA, to: world.users.recB })}::jsonb)`;
  await database.admin`update app.application set owner_id=${world.users.recB} where id=${first.id}`;
}, 180_000);
afterAll(async () => {
  await pool?.end();
  await database?.drop();
});
const values = (result: Awaited<ReturnType<typeof getStatisticsFunnel>>) =>
  result.steps.map((step) => step.value);
describe('cohort funnel [STAT-02, D319, VIS-03]', () => {
  it.each(['admin', 'finance'] as const)(
    '%s deduplicates handovers and excludes routed-only candidates and prior cohorts',
    async (name) => {
      const result = await getStatisticsFunnel(context(name), query());
      expect(result.base).toBe(4);
      expect(values(result)).toEqual([4, 4, 3, 3, 3, 2, 1, 1]);
      expect(statisticsFunnelSchema.parse(result)).toEqual(result);
      expect(JSON.stringify(result)).not.toMatch(
        /candidateId|fullName|ownerId/,
      );
      expect(result.period.from).toBe('2026-12-01');
    },
  );
  it('credits the cohort day owner and follows later in-scope applications', async () => {
    expect(values(await getStatisticsFunnel(context('recA'), query()))).toEqual(
      [2, 2, 1, 1, 1, 1, 0, 0],
    );
    expect((await getStatisticsFunnel(context('recB'), query())).base).toBe(1);
    expect((await getStatisticsFunnel(context('recD'), query())).base).toBe(0);
    expect(
      (
        await getStatisticsFunnel(
          context('recA'),
          query({ period: 'LAST_MONTH' }),
        )
      ).base,
    ).toBe(1);
  });
  it('keeps mixed roles scoped per vertical', async () => {
    expect((await getStatisticsFunnel(context('head'), query())).base).toBe(3);
    const mixed = context('recA', [
      { role: 'RECRUITER', verticalId: world.verticals.v1 },
      { role: 'HEAD_RECRUITER', verticalId: world.verticals.v2 },
    ]);
    expect((await getStatisticsFunnel(mixed, query())).base).toBe(3);
    const hr = context('recA', [
      { role: 'RECRUITER', verticalId: world.verticals.v1 },
      { role: 'HR', verticalId: world.verticals.v2 },
    ]);
    expect((await getStatisticsFunnel(hr, query())).base).toBe(2);
  });
  it.each(['hr', 'tlA', 'nobody'] as const)(
    '%s has no access',
    async (name) => {
      await expect(
        getStatisticsFunnel(context(name), query()),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    },
  );
  it('denies Head HR and requires global MFA', async () => {
    await expect(
      getStatisticsFunnel(
        context('hr', [{ role: 'HEAD_HR', verticalId: world.verticals.v1 }]),
        query(),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(
      getStatisticsFunnel(
        context('finance', world.roles.finance, 'aal1'),
        query(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
  });
  it('checks all four filters and rejects foreign values', async () => {
    const selected = await getStatisticsFunnel(
      context('admin'),
      query({
        verticalId: world.verticals.v2,
        positionId: world.positions.p2,
        teamLeadId: world.users.tlC,
        recruiterId: world.users.recC,
      }),
    );
    expect(values(selected)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    for (const input of [
      { verticalId: world.verticals.v2 },
      { positionId: world.positions.p2 },
      { teamLeadId: world.users.tlC },
      { recruiterId: world.users.recC },
    ])
      await expect(
        getStatisticsFunnel(context('head'), query(input)),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(
      getStatisticsFunnel(
        context('recA'),
        query({ recruiterId: world.users.recA }),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
  it('recomputes history after move back and excludes deleted applications', async () => {
    const id = rows[1]!.id;
    try {
      await database.admin`update app.application set max_stage_reached=5 where id=${id}`;
      expect(
        values(await getStatisticsFunnel(context('admin'), query())),
      ).toEqual([4, 4, 3, 3, 3, 1, 1, 1]);
      await database.admin`update app.application set deleted_at=now(),deleted_by=${world.users.admin},delete_reason='Fixture' where id=${id}`;
      expect(
        values(await getStatisticsFunnel(context('admin'), query())),
      ).toEqual([4, 4, 3, 2, 2, 1, 1, 1]);
    } finally {
      await database.admin`update app.application set max_stage_reached=6,deleted_at=null,deleted_by=null,delete_reason=null where id=${id}`;
    }
  });
  it('excludes deleted candidates but counts purged people', async () => {
    const id = rows[0]!.candidateId;
    try {
      await database.admin`update app.candidate set deleted_at=now(),deleted_by=${world.users.admin},delete_reason='Fixture' where id=${id}`;
      expect((await getStatisticsFunnel(context('admin'), query())).base).toBe(
        3,
      );
      await database.admin`update app.candidate set purged_at=now(),purged_by=${world.users.admin},full_name=null where id=${id}`;
      expect((await getStatisticsFunnel(context('admin'), query())).base).toBe(
        4,
      );
    } finally {
      await database.admin`update app.candidate set full_name='Fixture',deleted_at=null,deleted_by=null,delete_reason=null,purged_at=null,purged_by=null where id=${id}`;
    }
  });
  it('handles empty cohorts and custom validation', async () => {
    const empty = await getStatisticsFunnel(
      context('admin'),
      query({ period: 'CUSTOM', from: '2026-01-01', to: '2026-01-01' }),
    );
    expect(empty.base).toBe(0);
    expect(values(empty)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    await expect(
      getStatisticsFunnel(
        context('admin'),
        query({ period: 'CUSTOM', from: '2026-12-20', to: '2026-12-01' }),
      ),
    ).rejects.toMatchObject({
      status: 400,
      errors: [{ path: 'query.from', code: 'after_end' }],
    });
  });
});
