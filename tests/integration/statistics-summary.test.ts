import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { seedDemo } from '../../server/db/seed/index';
import { fixedClock } from '../../server/domain/clock';
import {
  statisticsQuerySchema,
  statisticsSummarySchema,
} from '../../lib/schemas/statistics';
import { getStatisticsSummary } from '../../server/services/statistics-summary';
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
const query = (input: Record<string, string> = {}) =>
  statisticsQuerySchema.parse(input);
async function add(
  owner: Name,
  vertical: 'v1' | 'v2',
  created: string,
  start: string,
  passed: boolean,
) {
  const id = randomUUID(),
    candidateId = randomUUID();
  const ownerId = world.users[owner];
  const stamp = new Date(`${created}T10:00:00Z`);
  const admin = drizzle(database.admin, { schema });
  await admin.insert(schema.candidate).values({
    id: candidateId,
    verticalId: world.verticals[vertical],
    ownerId,
    sourcerId: world.users.recD,
    sourcerSince: stamp,
    lastActivityAt: stamp,
    fullName: 'Приватне ім’я кандидата',
  });
  await admin.insert(schema.application).values({
    id,
    candidateId,
    verticalId: world.verticals[vertical],
    vacancyId: vertical === 'v1' ? world.v.assignedOpen : world.v.otherAssigned,
    positionId: world.positions[vertical === 'v1' ? 'p1' : 'p2'],
    teamLeadId: world.users[vertical === 'v1' ? 'tlA' : 'tlC'],
    stage: 'PROBATION',
    maxStageReached: 7,
    ownerId,
    sourcerId: world.users.recD,
    sourceType: 'DIRECT',
    createdAt: stamp,
    stageEnteredAt: stamp,
    lastActivityAt: stamp,
  });
  await database.admin`insert into app.probation (application_id, start_date, probation_days, planned_end_date, status, actual_end_date, closed_at, closed_by, created_by) values (${id}, ${start}, 90, ${start}::date + 89, ${passed ? 'PASSED' : 'ACTIVE'}, ${passed ? '2026-12-20' : null}, ${passed ? '2026-12-20T10:00:00Z' : null}, ${passed ? world.users.hr : null}, ${world.users.hr})`;
  rows.push({ id, candidateId });
}
beforeAll(async () => {
  database = await createTemporaryDatabase();
  await seedDemo(database.source);
  pool = postgres(database.source.DATABASE_URL, { max: 3, prepare: false });
  db = drizzle(pool, { schema });
  world = await createVacancyWorld(database.admin);
  await add('recA', 'v1', '2026-12-01', '2026-12-10', true);
  await add('recB', 'v1', '2026-11-10', '2026-11-20', false);
  await add('recC', 'v2', '2026-12-02', '2026-12-15', false);
  await database.admin`insert into app.entity_event (occurred_at, actor_id, actor_kind, type, application_id, subject_type, subject_id, payload) values ('2026-12-15T10:00:00Z', ${world.users.admin}, 'USER', 'application.owner_reassigned', ${rows[0]!.id}, 'application', ${rows[0]!.id}, ${JSON.stringify({ v: 1, from: world.users.recA, to: world.users.recB })}::jsonb)`;
  await database.admin`update app.application set owner_id = ${world.users.recB} where id = ${rows[0]!.id}`;
}, 180_000);
afterAll(async () => {
  await pool?.end();
  await database?.drop();
});

describe('three statistics KPI counts [STAT-09, D319, VIS-03]', () => {
  it.each(['admin', 'finance'] as const)(
    '%s gets only global counts and server periods',
    async (name) => {
      const result = await getStatisticsSummary(context(name), query());
      expect(result).toEqual({
        period: {
          from: '2026-12-01',
          to: '2026-12-29',
          previousFrom: '2026-11-01',
          previousTo: '2026-11-29',
        },
        added: { value: 2, previous: 1 },
        hired: { value: 2, previous: 1 },
        passed: { value: 1, previous: 0 },
      });
      expect(statisticsSummarySchema.parse(result)).toEqual(result);
      expect(JSON.stringify(result)).not.toMatch(
        /candidateId|ownerId|fullName|Приватне|timeToHire/,
      );
    },
  );
  it('uses a different day credit for added, hired and passed rather than the sourcer', async () => {
    const a = await getStatisticsSummary(context('recA'), query());
    expect([a.added.value, a.hired.value, a.passed.value]).toEqual([1, 1, 0]);
    const b = await getStatisticsSummary(context('recB'), query());
    expect([b.added.value, b.hired.value, b.passed.value]).toEqual([0, 0, 1]);
    expect(b.added.previous).toBe(1);
    const sourced = await getStatisticsSummary(context('recD'), query());
    expect([
      sourced.added.value,
      sourced.hired.value,
      sourced.passed.value,
    ]).toEqual([0, 0, 0]);
  });
  it('scopes head and mixed roles per vertical', async () => {
    const head = await getStatisticsSummary(context('head'), query());
    expect([head.added.value, head.hired.value, head.passed.value]).toEqual([
      1, 1, 1,
    ]);
    const mixed = await getStatisticsSummary(
      context('recA', [
        { role: 'RECRUITER', verticalId: world.verticals.v1 },
        { role: 'HEAD_RECRUITER', verticalId: world.verticals.v2 },
      ]),
      query(),
    );
    expect([mixed.added.value, mixed.hired.value, mixed.passed.value]).toEqual([
      2, 2, 0,
    ]);
    const hr = await getStatisticsSummary(
      context('recA', [
        { role: 'RECRUITER', verticalId: world.verticals.v1 },
        { role: 'HR', verticalId: world.verticals.v2 },
      ]),
      query(),
    );
    expect(hr.added.value).toBe(1);
  });
  it.each(['hr', 'tlA', 'nobody'] as const)('%s is denied', async (name) => {
    await expect(
      getStatisticsSummary(context(name), query()),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
  it('denies Head HR and withheld global grants', async () => {
    await expect(
      getStatisticsSummary(
        context('hr', [{ role: 'HEAD_HR', verticalId: world.verticals.v1 }]),
        query(),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      getStatisticsSummary(
        context('finance', world.roles.finance, 'aal1'),
        query(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
  });
  it('rejects foreign filters and any recruiter picker for an own-only viewer', async () => {
    await expect(
      getStatisticsSummary(
        context('head'),
        query({ verticalId: world.verticals.v2 }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      getStatisticsSummary(
        context('recA'),
        query({ recruiterId: world.users.recA }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    const filtered = await getStatisticsSummary(
      context('admin'),
      query({ verticalId: world.verticals.v2, positionId: world.positions.p2 }),
    );
    expect(filtered.added.value).toBe(1);
  });
  it('returns zero counts and validates custom dates with precise field errors', async () => {
    const empty = await getStatisticsSummary(
      context('admin'),
      query({ period: 'CUSTOM', from: '2026-01-01', to: '2026-01-01' }),
    );
    expect(empty.added).toEqual({ value: 0, previous: 0 });
    await expect(
      getStatisticsSummary(
        context('admin'),
        query({ period: 'CUSTOM', from: '2026-12-20', to: '2026-12-01' }),
      ),
    ).rejects.toMatchObject({
      status: 400,
      errors: [{ path: 'query.from', code: 'after_end' }],
    });
  });
  it('removes deleted candidates retrospectively and keeps purged candidates counted', async () => {
    const id = rows[0]!.candidateId;
    try {
      await database.admin`update app.candidate set deleted_at = '2026-12-21T10:00:00Z', deleted_by = ${world.users.admin}, delete_reason = 'Тест' where id = ${id}`;
      expect(
        (await getStatisticsSummary(context('admin'), query())).hired.value,
      ).toBe(1);
      await database.admin`update app.candidate set purged_at = '2026-12-21T10:00:00Z', purged_by = ${world.users.admin}, full_name = null where id = ${id}`;
      expect(
        (await getStatisticsSummary(context('admin'), query())).hired.value,
      ).toBe(2);
    } finally {
      await database.admin`update app.candidate set full_name = 'Відновлений кандидат', deleted_at = null, deleted_by = null, delete_reason = null, purged_at = null, purged_by = null where id = ${id}`;
    }
  });
});
