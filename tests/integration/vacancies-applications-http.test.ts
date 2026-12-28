import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { decodeJwt } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GET as applications } from '../../app/api/v1/vacancies/[vacancyId]/applications/route';
import { GET as counts } from '../../app/api/v1/vacancies/[vacancyId]/stage-counts/route';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  vacancyApplicationPageSchema,
  vacancyStageCountsSchema,
} from '../../lib/schemas/vacancy-application';
import { createSupabaseIdentityVerifier } from '../../server/auth/supabase-identity';
import type { IdentityVerifier } from '../../server/context/identity';
import * as schema from '../../server/db/schema';
import { problemSchema, buildOpenApiDocument } from '../../server/http/openapi';
import { logger } from '../../server/observability/logger';
import { insertProbations } from '../../server/repositories/probation';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { FakeAuthServer, TEST_APP_URL } from '../support/auth-fakes';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import {
  identityToken,
  sessionCookie,
  startJwksFixture,
} from '../unit/auth/jwks-fixture';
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
let world: VacancyWorld;
let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let provider: FakeAuthServer;
let verify: IdentityVerifier;
let paging: string;
const expectedPageIds: string[] = [];
const tokens = new Map<string, string>();
const sessions = new Map<string, string>();
const logs: string[] = [];
type Name = keyof VacancyWorld['users'];
type Stage = typeof schema.application.$inferInsert.stage;
const rows = new Map<string, string>();
async function add(
  label: string,
  stage: Stage,
  owner: Name = 'recA',
  vacancyId = world.v.assignedOpen,
  sourcer: Name = owner,
) {
  const candidateId = randomUUID();
  const id = randomUUID();
  await writer.insert(schema.candidate).values({
    id: candidateId,
    verticalId: world.verticals.v1,
    fullName: `Private ${label}`,
    email: 'hidden-contact@fixture.test',
    phone: '+380991112233',
    ownerId: world.users[owner],
    sourcerId: world.users[sourcer],
    sourcerSince: now,
    lastActivityAt: now,
  });
  const active = ACTIVE_APPLICATION_STAGES.some((value) => value === stage);
  await writer.insert(schema.application).values({
    id,
    candidateId,
    vacancyId,
    verticalId: world.verticals.v1,
    positionId: world.positions.p1,
    teamLeadId: world.users.tlA,
    ownerId: world.users[owner],
    sourcerId: world.users[sourcer],
    sourceType: 'DIRECT',
    stage,
    maxStageReached:
      stage === 'NEW'
        ? 1
        : stage === 'SUBMITTED_TO_TL'
          ? 3
          : stage === 'POLYGRAPH'
            ? 5
            : 7,
    closedAt: active ? null : now,
    stageEnteredAt: new Date('2026-11-08T12:00:00Z'),
    lastActivityAt: now,
  });
  rows.set(label, id);
  if (stage === 'PROBATION')
    await insertProbations(writer, [
      {
        id: randomUUID(),
        applicationId: id,
        startDate: '2026-11-08',
        probationDays: 90,
        createdBy: world.users[owner],
      },
    ]);
  return id;
}
beforeAll(async () => {
  vi.spyOn(logger, 'info').mockImplementation((entry: unknown) => {
    logs.push(JSON.stringify(entry));
  });
  vi.spyOn(logger, 'error').mockImplementation((entry: unknown) => {
    logs.push(JSON.stringify(entry));
  });
  world = await createVacancyWorld(admin);
  jwks = await startJwksFixture();
  provider = new FakeAuthServer(jwks, admin, () => now);
  verify = createSupabaseIdentityVerifier({ supabaseUrl: jwks.origin });
  for (const [key, roles] of Object.entries(world.roles)) {
    const userId = z.uuid().parse(Reflect.get(world.users, key));
    const authUserId = randomUUID();
    await writer
      .update(schema.appUser)
      .set({ authUserId, activatedAt: now })
      .where(eq(schema.appUser.id, userId));
    for (const role of roles)
      await writer.insert(schema.userRole).values({ userId: userId, ...role });
    for (const aal of ['aal1', 'aal2'] as const) {
      const issued = await provider.issueSession(authUserId, aal);
      await writer.insert(schema.userSession).values({
        sessionId: issued.sessionId,
        userId: userId,
        method: 'MAGIC_LINK',
        startedAt: now,
        lastSeenAt: now,
        mfaVerifiedAt: aal === 'aal2' ? now : null,
      });
      tokens.set(`${key}:${aal}`, issued.accessToken);
      sessions.set(`${key}:${aal}`, issued.sessionId);
    }
  }
  await writer.insert(schema.userRole).values({
    userId: world.users.nobody,
    role: 'HEAD_HR',
    verticalId: world.verticals.v1,
  });
  await add('mine', 'NEW');
  await add('other', 'NEW', 'recB');
  await add('submitted', 'SUBMITTED_TO_TL', 'recB');
  await add('poly', 'POLYGRAPH', 'recB');
  await add('probation', 'PROBATION');
  await add('closedMine', 'WITHDRAWN');
  await add('closedOther', 'PROBATION_FAILED', 'recB');
  await add('history', 'WITHDRAWN', 'recB', world.v.unassignedOnHold, 'recD');
  paging = await world.addVacancy({}, [world.users.recA]);
  for (let index = 0; index < 27; index++)
    expectedPageIds.push(await add(`page${index}`, 'NEW', 'recA', paging));
  await admin`update app.application set last_activity_at = '2026-12-13T12:00:00.123456Z'::timestamptz where vacancy_id = ${paging}`;
  expectedPageIds.sort().reverse();
  await recountStageCounts(writer);
}, 120_000);
afterAll(async () => {
  for (const map of [tokens, sessions]) map.clear();
  const cleanup = await Promise.allSettled([provider?.cleanup(), jwks?.stop()]);
  await Promise.all(
    [admin, writerClient, runtime].map((client) => client.end()),
  );
  vi.restoreAllMocks();
  expect(cleanup.every((result) => result.status === 'fulfilled')).toBe(true);
});
function credential(name: Name, aal: 'aal1' | 'aal2' = 'aal2') {
  return z.string().parse(tokens.get(`${name}:${aal}`));
}
function request(
  route: 'applications' | 'stage-counts',
  token: string | null,
  id = world.v.assignedOpen,
  query = '',
  cookie = false,
) {
  const headers = new Headers();
  if (token)
    headers.set(
      cookie ? 'cookie' : 'authorization',
      cookie ? sessionCookie(token) : `Bearer ${token}`,
    );
  return (route === 'applications' ? applications : counts)(
    new Request(`${TEST_APP_URL}/api/v1/vacancies/${id}/${route}${query}`, {
      headers,
    }),
    { params: Promise.resolve({ vacancyId: id }) },
  );
}
async function problem(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('content-type')).toContain(
    'application/problem+json',
  );
  const body = problemSchema.strict().parse(await response.json());
  expect(body.requestId).toBe(response.headers.get('x-request-id'));
  const { requestId, ...stable } = body;
  expect(requestId).toBeTruthy();
  expect(stable).toMatchObject({ status, code });
  return stable;
}
async function rejectRequest(...args: Parameters<typeof request>) {
  return problem(await request(...args), 400, 'VALIDATION_FAILED');
}
async function notFound(...args: Parameters<typeof request>) {
  return problem(await request(...args), 404, 'NOT_FOUND');
}
async function unauthorized(
  route: Parameters<typeof request>[0],
  token: string | null,
  code = 'UNAUTHENTICATED',
) {
  return problem(await request(route, token), 401, code);
}
async function page(name: Name, id = world.v.assignedOpen, query = '') {
  const response = await request('applications', credential(name), id, query);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const text = await response.text();
  for (const secret of [
    'hidden-contact@fixture.test',
    '+380991112233',
    'contacts',
    'total',
    'cursorTime',
    'stageEnteredAt',
  ])
    expect(text).not.toContain(secret);
  return vacancyApplicationPageSchema.parse(JSON.parse(text));
}
describe('VAC04 actual GET exports with real local JWT and SQL [STORY-VAC-04-3, STORY-VIS-03-1]', () => {
  it('registers the actual exported operations with the generated strict schemas', () => {
    const published: unknown = JSON.parse(
      readFileSync('openapi/openapi.json', 'utf8'),
    );
    const actual = buildOpenApiDocument();
    expect(Object.keys(actual.paths ?? {}).sort()).toEqual([
      '/vacancies/{vacancyId}/applications',
      '/vacancies/{vacancyId}/stage-counts',
    ]);
    expect(published).toMatchObject(actual);
  });
  it.each([
    [
      'admin',
      ['mine', 'other', 'submitted', 'poly', 'probation'],
      ['closedMine', 'closedOther'],
    ],
    [
      'head',
      ['mine', 'other', 'submitted', 'poly', 'probation'],
      ['closedMine', 'closedOther'],
    ],
    ['recA', ['mine', 'probation'], ['closedMine']],
    ['recB', ['other', 'submitted', 'poly'], ['closedOther']],
    ['tlA', ['submitted', 'poly', 'probation'], ['closedMine', 'closedOther']],
    ['hr', ['poly', 'probation'], ['closedMine', 'closedOther']],
    ['nobody', ['poly', 'probation'], ['closedMine', 'closedOther']],
  ] satisfies [Name, string[], string[]][])(
    '%s gets only visible rows and matching canonical counts',
    async (name, activeLabels, closedLabels) => {
      const active = await page(name);
      const closed = await page(name, world.v.assignedOpen, '?state=closed');
      expect(active.items.map((row) => row.id).sort()).toEqual(
        activeLabels.map((label) => rows.get(label)).sort(),
      );
      expect(closed.items.map((row) => row.id).sort()).toEqual(
        closedLabels.map((label) => rows.get(label)).sort(),
      );
      for (const row of [...active.items, ...closed.items]) {
        const keys = ['candidate', 'id', 'lastActivityAt', 'owner', 'stage'];
        if (row.stage === 'PROBATION') keys.push('probation');
        expect(Object.keys(row).sort()).toEqual(keys.sort());
        expect(Object.keys(row.candidate).sort()).toEqual([
          'fullName',
          'id',
          'number',
        ]);
        expect(Object.keys(row.owner).sort()).toEqual([
          'fullName',
          'id',
          'isActive',
        ]);
      }
      const response = await request('stage-counts', credential(name));
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      const result = vacancyStageCountsSchema.parse(await response.json());
      expect(Object.keys(result).sort()).toEqual(['closed', 'stages']);
      expect(result.stages).toEqual(
        ACTIVE_APPLICATION_STAGES.map((stage) => ({
          stage,
          count: active.items.filter((row) => row.stage === stage).length,
        })),
      );
      expect(result.closed).toBe(closed.items.length);
      expect(active.nextCursor).toBeNull();
      expect(closed.nextCursor).toBeNull();
    },
  );
  it('walks 25 plus 2 equal microsecond rows without gaps and keeps the token private', async () => {
    const first = await page('recA', paging);
    expect(first.items).toHaveLength(25);
    expect(first.nextCursor).toEqual(expect.any(String));
    const last = await page('recA', paging, `?cursor=${first.nextCursor}`);
    expect(last.items).toHaveLength(2);
    expect(last.nextCursor).toBeNull();
    expect([...first.items, ...last.items].map((row) => row.id)).toEqual(
      expectedPageIds,
    );
    expect(
      new Set([...first.items, ...last.items].map((row) => row.id)).size,
    ).toBe(27);
  });
  it('refuses valid-shaped cursors bound to another viewer, tab, parent or revoked effective grants', async () => {
    const { nextCursor } = await page('recA', paging);
    expect(nextCursor).toBeTruthy();
    for (const [name, id, query] of [
      ['head', paging, `?cursor=${nextCursor}`],
      ['recA', paging, `?state=closed&cursor=${nextCursor}`],
      ['recA', world.v.assignedOpen, `?cursor=${nextCursor}`],
    ] satisfies [Name, string, string][])
      await rejectRequest('applications', credential(name), id, query);
    await writer
      .delete(schema.userRole)
      .where(eq(schema.userRole.userId, world.users.recA));
    await writer.insert(schema.userRole).values({
      userId: world.users.recA,
      role: 'HR',
      verticalId: world.verticals.v1,
    });
    try {
      expect((await page('recA', paging)).items).toEqual([]);
      await rejectRequest(
        'applications',
        credential('recA'),
        paging,
        `?cursor=${nextCursor}`,
      );
    } finally {
      await writer
        .delete(schema.userRole)
        .where(eq(schema.userRole.userId, world.users.recA));
      await writer.insert(schema.userRole).values({
        userId: world.users.recA,
        role: 'RECRUITER',
        verticalId: world.verticals.v1,
      });
    }
  });
  it('keeps D53 closed-owner access but denies sourcer-only and returns identical parent/no-permission 404 envelopes', async () => {
    expect(
      (await page('recB', world.v.unassignedOnHold, '?state=closed')).items.map(
        (row) => row.id,
      ),
    ).toEqual([rows.get('history')]);
    const reference = await notFound(
      'applications',
      credential('admin'),
      randomUUID(),
    );
    for (const [name, id] of [
      ['finance', world.v.assignedOpen],
      ['recC', world.v.assignedOpen],
      ['tlB', world.v.assignedOpen],
      ['recD', world.v.unassignedOnHold],
      ['admin', world.v.deleted],
      ['head', world.v.draft],
      ['head', world.v.otherAssigned],
      ['admin', 'not-a-uuid'],
      ['admin', randomUUID()],
    ] satisfies [Name, string][]) {
      for (const route of ['applications', 'stage-counts'] as const)
        expect(
          await notFound(
            route,
            credential(name),
            id,
            route === 'applications' ? '?cursor=garbage' : '',
          ),
        ).toEqual(reference);
    }
  });
  it('validates lexical query shape before parent scope but permission before malformed input', async () => {
    for (const query of [
      '?state=private',
      '?state=active&state=closed',
      '?cursor=',
      `?cursor=${'a'.repeat(161)}`,
      '?cursor=bad%20token',
      '?app=hidden',
    ]) {
      const visible = await rejectRequest(
        'applications',
        credential('head'),
        world.v.assignedOpen,
        query,
      );
      expect(
        await rejectRequest(
          'applications',
          credential('head'),
          world.v.otherAssigned,
          query,
        ),
      ).toEqual(visible);
      await notFound(
        'applications',
        credential('finance'),
        world.v.assignedOpen,
        query,
      );
    }
    await rejectRequest(
      'applications',
      credential('recA'),
      world.v.assignedOpen,
      '?cursor=garbage',
    );
  });
  it('verifies JWT signatures, issuer, expiry, cookies and MFA before returning data', async () => {
    const valid = credential('admin');
    const payload = decodeJwt(valid);
    const parts = valid.split('.');
    const forged = `${parts[0]}.${parts[1]}.${parts[2]?.startsWith('A') ? 'B' : 'A'}${parts[2]?.slice(1)}`;
    const expired = await identityToken(jwks, {
      ...payload,
      exp: Math.floor(Date.now() / 1000) - 120,
    });
    const foreign = await identityToken(jwks, {
      ...payload,
      iss: 'https://invalid.fixture.test/auth/v1',
    });
    for (const route of ['applications', 'stage-counts'] as const) {
      expect((await request(route, valid)).status).toBe(200);
      for (const token of [null, 'invalid.jwt.token', forged, expired, foreign])
        await unauthorized(route, token);
      await unauthorized(route, credential('admin', 'aal1'), 'MFA_REQUIRED');
      expect((await request(route, credential('recA', 'aal1'))).status).toBe(
        200,
      );
      expect(
        (
          await request(
            route,
            credential('admin'),
            world.v.assignedOpen,
            '',
            true,
          )
        ).status,
      ).toBe(200);
    }
    expect(jwks.requests).toBeGreaterThan(0);
  });
  it('requires app-recorded MFA and live provider/app sessions despite a valid signed token', async () => {
    const session = z.uuid().parse(sessions.get('admin:aal2'));
    await writer
      .update(schema.userSession)
      .set({ mfaVerifiedAt: null })
      .where(eq(schema.userSession.sessionId, session));
    try {
      for (const route of ['applications', 'stage-counts'] as const)
        await unauthorized(route, credential('admin'), 'MFA_REQUIRED');
    } finally {
      await writer
        .update(schema.userSession)
        .set({ mfaVerifiedAt: now })
        .where(eq(schema.userSession.sessionId, session));
    }
    const userSession = z.uuid().parse(sessions.get('recA:aal1'));
    await writer
      .delete(schema.userSession)
      .where(eq(schema.userSession.sessionId, userSession));
    for (const route of ['applications', 'stage-counts'] as const)
      await unauthorized(route, credential('recA', 'aal1'), 'SESSION_EXPIRED');
    await admin`update auth.sessions set not_after = ${new Date(now.getTime() - 1000)} where id = ${sessions.get('recB:aal1') ?? ''}`;
    for (const route of ['applications', 'stage-counts'] as const)
      await unauthorized(route, credential('recB', 'aal1'), 'SESSION_EXPIRED');
  });
  it('keeps contacts, raw query input, cursor and tokens out of completion logs', async () => {
    await rejectRequest(
      'applications',
      credential('head'),
      world.v.assignedOpen,
      '?state=PRIVATE_INPUT_SENTINEL',
    );
    const text = logs.join('\n');
    for (const secret of [
      'hidden-contact@fixture.test',
      '+380991112233',
      'PRIVATE_INPUT_SENTINEL',
      ...tokens.values(),
    ])
      expect(text).not.toContain(secret);
    expect(logs.length).toBeGreaterThan(0);
  });
});
