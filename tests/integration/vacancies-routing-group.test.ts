import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GET as detail } from '../../app/api/v1/vacancies/[vacancyId]/route';
import { GET as group } from '../../app/api/v1/vacancies/[vacancyId]/routing-group/route';
import { routingGroupSchema } from '../../lib/schemas/routing-group';
import { vacancyDetailSchema } from '../../lib/schemas/vacancy';
import { createSupabaseIdentityVerifier } from '../../server/auth/supabase-identity';
import type { IdentityVerifier } from '../../server/context/identity';
import * as schema from '../../server/db/schema';
import { logger } from '../../server/observability/logger';
import { FakeAuthServer, TEST_APP_URL } from '../support/auth-fakes';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { connectTestDatabase, testDatabaseUrls } from './database';

vi.mock('../../server/context/app', () => ({
  appContextDependencies: {
    db: () => db,
    clock: { now: () => new Date(now) },
    verifyIdentity: (headers: Headers) => verify(headers),
  },
}));
const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const writerClient = connectTestDatabase(urls.migration);
const runtime = connectTestDatabase(urls.runtime);
const db = drizzle(runtime, { schema });
const writer = drizzle(writerClient, { schema });
const now = new Date('2026-12-13T12:00:00Z');
type Name = keyof VacancyWorld['users'];
let world: VacancyWorld;
let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let provider: FakeAuthServer;
let verify: IdentityVerifier;
const tokens = new Map<Name, string>();
const ids = { full: '', idle: '' };

beforeAll(async () => {
  vi.spyOn(logger, 'info').mockImplementation(() => {});
  world = await createVacancyWorld(admin);
  jwks = await startJwksFixture();
  provider = new FakeAuthServer(jwks, admin, () => now);
  verify = createSupabaseIdentityVerifier({ supabaseUrl: jwks.origin });
  for (const [key, roles] of Object.entries(world.roles)) {
    const name = key as Name;
    const userId = world.users[name];
    const authUserId = randomUUID();
    await writer
      .update(schema.appUser)
      .set({ authUserId, activatedAt: now })
      .where(eq(schema.appUser.id, userId));
    const granted =
      name === 'nobody'
        ? [{ role: 'HEAD_HR' as const, verticalId: world.verticals.v1 }]
        : roles;
    for (const role of granted)
      await writer.insert(schema.userRole).values({ userId, ...role });
    const issued = await provider.issueSession(authUserId, 'aal2');
    await writer.insert(schema.userSession).values({
      sessionId: issued.sessionId,
      userId,
      method: 'MAGIC_LINK',
      startedAt: now,
      lastSeenAt: now,
      mfaVerifiedAt: now,
    });
    tokens.set(name, issued.accessToken);
  }
  ids.full = await world.addVacancy({
    title: 'Заповнена',
    team_lead_id: world.users.tlA,
    headcount: 1,
  });
  ids.idle = await world.addVacancy({
    title: 'Неактивний тімлід',
    team_lead_id: world.users.tlB,
  });
  await writer
    .insert(schema.vacancyStageCount)
    .values({ vacancyId: ids.full, stage: 'PROBATION', count: 1 });
  await writer.insert(schema.teamLeadPriority).values({
    verticalId: world.verticals.v1,
    userId: world.users.tlA,
    priority: 3,
  });
  await writer
    .update(schema.vacancy)
    .set({ tlPriorityOverride: 0 })
    .where(eq(schema.vacancy.id, world.v.unassignedOpen));
  await writer
    .update(schema.appUser)
    .set({ isActive: false, deactivatedAt: now })
    .where(eq(schema.appUser.id, world.users.tlB));
}, 120_000);

afterAll(async () => {
  tokens.clear();
  await writer
    .delete(schema.vacancyStageCount)
    .where(eq(schema.vacancyStageCount.vacancyId, ids.full));
  await writer
    .delete(schema.teamLeadPriority)
    .where(inArray(schema.teamLeadPriority.userId, [world.users.tlA]));
  await Promise.allSettled([provider?.cleanup(), jwks?.stop()]);
  await Promise.all(
    [admin, writerClient, runtime].map((client) => client.end()),
  );
  vi.restoreAllMocks();
});

function get(
  route: typeof detail | typeof group,
  name: Name | null,
  id: string,
) {
  const headers = new Headers();
  if (name)
    headers.set(
      'authorization',
      `Bearer ${z.string().parse(tokens.get(name))}`,
    );
  return route(
    new Request(`${TEST_APP_URL}/api/v1/vacancies/${id}`, { headers }),
    { params: Promise.resolve({ vacancyId: id }) },
  );
}

async function read(name: Name, id: string) {
  const response = await get(group, name, id);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return routingGroupSchema.parse(await response.json());
}

describe('GET routing group [ROUTE-01, ROUTE-11, D188]', () => {
  it('lists the published open vacancies of the group in routing order', async () => {
    const body = await read('admin', world.v.assignedOpen);
    expect(body.autoRouting).toBe(true);
    expect(
      body.items.map((row) => [
        row.vacancyId,
        row.priority,
        row.prioritySource,
        row.skip,
        row.teamLeadName,
      ]),
    ).toEqual([
      [world.v.unassignedOpen, 0, 'VACANCY', null, 'Користувач tlA'],
      [world.v.assignedOpen, 3, 'VERTICAL', null, 'Користувач tlA'],
      [ids.full, 3, 'VERTICAL', 'FULL', 'Користувач tlA'],
      [world.v.recruiterInitiated, null, null, 'NO_TEAM_LEAD', null],
      [ids.idle, null, null, 'NO_TEAM_LEAD', 'Користувач tlB'],
    ]);
  });

  it('reports the switch of the vertical', async () => {
    const set = (autoRoutingEnabled: boolean) =>
      writer
        .update(schema.vertical)
        .set({ autoRoutingEnabled })
        .where(eq(schema.vertical.id, world.verticals.v1));
    await set(false);
    expect((await read('head', world.v.assignedOpen)).autoRouting).toBe(false);
    await set(true);
  });

  it.each([
    ['admin', 'assignedOpen', 200],
    ['head', 'assignedOpen', 200],
    ['recA', 'assignedOpen', 200],
    ['recB', 'unassignedOpen', 200],
    ['recB', 'assignedOpen', 404],
    ['recC', 'assignedOpen', 404],
    ['tlA', 'assignedOpen', 404],
    ['hr', 'assignedOpen', 404],
    ['nobody', 'assignedOpen', 404],
    ['finance', 'assignedOpen', 404],
    ['head', 'otherAssigned', 404],
    ['head', 'deleted', 404],
  ] as const)('%s on %s gets %i', async (name, key, status) => {
    const response = await get(group, name, world.v[key]);
    expect(response.status).toBe(status);
    const shown = await get(detail, name, world.v[key]);
    if (shown.status === 200)
      expect(
        vacancyDetailSchema.parse(await shown.json()).canReadRoutingGroup,
      ).toBe(status === 200);
    else expect(status).toBe(404);
  });

  it('answers 401 without a session and 404 for a malformed id', async () => {
    expect((await get(group, null, world.v.assignedOpen)).status).toBe(401);
    expect((await get(group, 'admin', 'not-a-uuid')).status).toBe(404);
  });

  it('gives a recruiter a link only to vacancies they can open, and nothing beyond the panel fields', async () => {
    const body = await read('recA', world.v.assignedOpen);
    const open = Object.fromEntries(
      body.items.map((row) => [row.vacancyId, row.canOpen]),
    );
    expect(open[world.v.assignedOpen]).toBe(true);
    expect(open[world.v.unassignedOpen]).toBe(true);
    expect(open[world.v.recruiterInitiated]).toBe(false);
    expect(
      (await read('admin', world.v.assignedOpen)).items.every(
        (row) => row.canOpen,
      ),
    ).toBe(true);
    expect(Object.keys(body.items[0]!).sort()).toEqual([
      'canOpen',
      'priority',
      'prioritySource',
      'publicNo',
      'skip',
      'teamLeadName',
      'title',
      'vacancyId',
    ]);
  });
});
