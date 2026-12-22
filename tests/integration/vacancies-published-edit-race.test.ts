import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { eq, sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createVacancySchema,
  vacancyDetailSchema,
  vacancyIdParamsSchema,
} from '../../lib/schemas/vacancy';
import {
  updatePublishedVacancySchema,
  publishedVacancyUpdatedSchema,
} from '../../lib/schemas/vacancy-published-edit';
import { DEMO_VERTICALS, seedDemo } from '../../server/db/seed/index';
import {
  demoPositionId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { createVacancy } from '../../server/services/vacancy';
import type { DbExecutor } from '../../server/db';
import { createApplication } from '../../server/services/application-create';
import * as schema from '../../server/db/schema';
import { updatePublishedVacancy } from '../../server/services/vacancy-published-edit';
import { createLockRace } from '../support/lock-race';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { API_USERS } from '../postman/users';
import {
  addPosition,
  contextFor,
  problem,
  type Roles,
} from '../support/vacancy-write-harness';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const probe = connectTestDatabase(urls.migration);
const client = postgres(urls.runtime, { max: 8, prepare: false });
const db = drizzle(client, { schema });
const race = createLockRace(admin, probe);
let world: VacancyWorld;
let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
const input = { expectedVersion: 1, headcount: 2 };
const headRoles = (): Roles => [
  { role: 'HEAD_RECRUITER', verticalId: world.verticals.v1 },
];
beforeAll(async () => {
  world = await createVacancyWorld(admin);
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([
    admin.end(),
    probe.end(),
    client.end(),
    fixture.close(),
    jwks.stop(),
  ]);
});
async function actor(roles: Roles) {
  const id = randomUUID();
  await admin`insert into app.app_user (id,email,full_name,activated_at) values (${id},${`${id}@fixture.test`},'Published edit actor',now())`;
  for (const role of roles)
    await admin`insert into app.user_role (user_id,role,vertical_id) values (${id},${role.role},${role.verticalId})`;
  return id;
}
const state = async (id: string) =>
  (
    await admin`select version,status,headcount,position_id from app.vacancy where id=${id}`
  )[0];
const counts = async (id: string) =>
  (
    await admin`select
  (select count(*)::int from app.entity_event where vacancy_id=${id} and type='vacancy.updated') as events,
  (select count(*)::int from app.entity_event_pii p join app.entity_event e on e.id=p.event_id where e.vacancy_id=${id}) as side,
  (select count(*)::int from app.audit_log where entity_id=${id}::text and action='vacancy.updated') as audits`
  )[0];

async function positionRaceWorld() {
  const who = await actor(headRoles());
  const vacancyId = await world.addVacancy();
  const candidateId = randomUUID();
  await db.insert(schema.candidate).values({
    id: candidateId,
    fullName: 'Кандидат гонки D134',
    searchName: 'кандидат гонки d134',
    verticalId: world.verticals.v1,
    sourcerId: who,
    ownerId: who,
    sourcerSince: new Date('2026-11-01T00:00:00Z'),
    lastActivityAt: new Date('2026-11-01T00:00:00Z'),
    createdBy: who,
  });
  const positionId = await addPosition(db, world.verticals.v1, who);
  return { who, vacancyId, candidateId, positionId };
}

async function positionRace<T>(
  lock: SQL,
  change: (tx: DbExecutor) => Promise<void>,
  write: () => Promise<T>,
  waitsOn: string,
): Promise<T> {
  let ready: () => void = () => undefined;
  let failed: (error: unknown) => void = () => undefined;
  const holding = new Promise<void>((resolve, reject) => {
    ready = resolve;
    failed = reject;
  });
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const owner = drizzle(admin, { schema }).transaction(async (tx) => {
    await tx.execute(lock);
    await change(tx);
    ready();
    await held;
  });
  void owner.catch(failed);
  await holding;
  const writing = write();
  const settled = Promise.allSettled([owner, writing]);
  try {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const waiting =
        await probe`select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and state='active' and query ilike ${`%${waitsOn}%`}`;
      if (waiting.length) break;
      if (Date.now() > deadline) throw new Error('Position race never queued');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } finally {
    release();
    await settled;
  }
  await owner;
  return writing;
}

describe('position edit serializes with application creation [D134]', () => {
  it('refuses a queued position edit after an application creation commits', async () => {
    const w = await positionRaceWorld();
    const refused = await positionRace(
      sql`select id from app.vacancy where id=${w.vacancyId} for share`,
      async (tx) => {
        await createApplication(
          contextFor(tx, w.who, headRoles()),
          { candidateId: w.candidateId, vacancyId: w.vacancyId },
          randomUUID(),
        );
      },
      () =>
        problem(
          updatePublishedVacancy(
            contextFor(db, w.who, headRoles()),
            w.vacancyId,
            {
              expectedVersion: 1,
              positionId: w.positionId,
            },
          ),
        ),
      'for no key update',
    );
    expect(refused).toEqual({ status: 409, code: 'POSITION_CHANGE_BLOCKED' });
    expect(await state(w.vacancyId)).toMatchObject({
      version: 1,
      position_id: world.positions.p1,
    });
    expect(await counts(w.vacancyId)).toEqual({
      events: 0,
      side: 0,
      audits: 0,
    });
  });
  it('a queued application creation adopts the committed replacement position', async () => {
    const w = await positionRaceWorld();
    const created = await positionRace(
      sql`select id from app.vacancy where id=${w.vacancyId} for no key update`,
      async (tx) => {
        await updatePublishedVacancy(
          contextFor(tx, w.who, headRoles()),
          w.vacancyId,
          { expectedVersion: 1, positionId: w.positionId },
        );
      },
      () =>
        createApplication(
          contextFor(db, w.who, headRoles()),
          {
            candidateId: w.candidateId,
            vacancyId: w.vacancyId,
          },
          randomUUID(),
        ),
      'for share',
    );
    const [stored] = await db
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, created.id));
    expect(stored).toMatchObject({ positionId: w.positionId, stage: 'NEW' });
    expect(await state(w.vacancyId)).toMatchObject({
      version: 2,
      position_id: w.positionId,
    });
    expect(await counts(w.vacancyId)).toEqual({
      events: 1,
      side: 1,
      audits: 1,
    });
  });
});

describe('published field authorization and version races', () => {
  it('two same-version edits commit exactly one winner and one history triple', async () => {
    const who = await actor(headRoles());
    const id = await world.addVacancy();
    const ctx = contextFor(db, who, headRoles());
    const results = await race(
      (tx) => tx`select id from app.app_user where id=${who} for no key update`,
      async () => {},
      () =>
        Promise.allSettled([
          updatePublishedVacancy(ctx, id, input),
          updatePublishedVacancy(ctx, id, { ...input, headcount: 3 }),
        ]),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = results.find((r) => r.status === 'rejected');
    if (!loser) throw new Error('Missing stale loser');
    expect(await problem(Promise.reject(loser.reason))).toEqual({
      status: 409,
      code: 'STALE_STATE',
    });
    expect(await state(id)).toMatchObject({ version: 2 });
    expect(await counts(id)).toEqual({ events: 1, side: 1, audits: 1 });
  });
  it.each(['role', 'active', 'closed', 'claim'] as const)(
    '%s commits before the queued edit; fresh gates beat stale',
    async (kind) => {
      const who = await actor(headRoles());
      const id = await world.addVacancy();
      const refused = await race(
        (tx) =>
          tx`select id from app.app_user where id=${who} for no key update`,
        async (tx) => {
          if (kind === 'role')
            await tx`delete from app.user_role where user_id=${who}`;
          else if (kind === 'active')
            await tx`update app.app_user set is_active=false,deactivated_at=now() where id=${who}`;
          else {
            await tx`select id from app.vacancy where id=${id} for no key update`;
            if (kind === 'closed')
              await tx`update app.vacancy set status='CANCELLED',closed_at=now(),cancelled_at=now(),version=version+1 where id=${id}`;
            else {
              await tx`insert into app.vacancy_recruiter (vacancy_id,user_id,assigned_by) values (${id},${world.users.recA},${who})`;
              await tx`update app.vacancy set version=version+1 where id=${id}`;
            }
          }
        },
        () =>
          problem(
            updatePublishedVacancy(contextFor(db, who, headRoles()), id, input),
          ),
      );
      expect(refused).toEqual(
        kind === 'role' || kind === 'active'
          ? { status: 403, code: 'FORBIDDEN' }
          : {
              status: 409,
              code: kind === 'closed' ? 'VACANCY_FIELDS_LOCKED' : 'STALE_STATE',
            },
      );
      expect((await state(id))?.headcount).toBe(1);
      expect(await counts(id)).toEqual({ events: 0, side: 0, audits: 0 });
    },
  );
  it('locked Team Lead ownership outranks stale after reassignment', async () => {
    const roles: Roles = [
      { role: 'TEAM_LEAD', verticalId: world.verticals.v1 },
    ];
    const who = await actor(roles);
    const id = await world.addVacancy({ team_lead_id: who });
    const refused = await race(
      (tx) => tx`select id from app.app_user where id=${who} for no key update`,
      async (tx) => {
        await tx`select id from app.vacancy where id=${id} for no key update`;
        await tx`update app.vacancy set team_lead_id=${world.users.tlB},version=version+1 where id=${id}`;
      },
      () =>
        problem(updatePublishedVacancy(contextFor(db, who, roles), id, input)),
    );
    expect(refused).toEqual({ status: 403, code: 'FORBIDDEN' });
    expect(await counts(id)).toEqual({ events: 0, side: 0, audits: 0 });
  });
  it('position deactivation serializes users→position→vacancy without holding vacancy while waiting on position', async () => {
    const who = await actor(headRoles());
    const id = await world.addVacancy();
    const name = `Race position ${randomUUID()}`;
    const positionId = randomUUID();
    await admin`insert into app.position(id,vertical_id,name,name_key,created_by) values(${positionId},${world.verticals.v1},${name},${name.toLowerCase()},${who})`;
    let acquired: (pid: number) => void = () => undefined;
    let failed: (error: unknown) => void = () => undefined;
    const positionLocked = new Promise<number>((resolve, reject) => {
      acquired = resolve;
      failed = reject;
    });
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holding = admin
      .begin(async (tx) => {
        await tx`select id from app.position where id=${positionId} for no key update`;
        await tx`update app.position set is_active=false where id=${positionId}`;
        const [row] = await tx<
          { pid: number }[]
        >`select pg_backend_pid() as pid`;
        if (!row) throw new Error('Position owner backend not found');
        acquired(row.pid);
        await released;
      })
      .catch((error: unknown) => {
        failed(error);
        throw error;
      });
    const writing = positionLocked.then(() =>
      problem(
        updatePublishedVacancy(contextFor(db, who, headRoles()), id, {
          ...input,
          positionId,
        }),
      ),
    );
    const settled = Promise.allSettled([holding, writing]);
    try {
      const ownerPid = await positionLocked;
      await expect
        .poll(
          async () =>
            (
              await probe`select 1 from pg_stat_activity where datname=current_database()
                and ${ownerPid}=any(pg_blocking_pids(pid)) and wait_event_type='Lock'
                and state='active' and query ilike '%position%' and query ilike '%for share%'`
            ).length,
          { timeout: 10_000 },
        )
        .toBe(1);
      await expect(
        probe.begin(async (tx) => {
          await tx`set local lock_timeout='1s'`;
          await tx`select id from app.vacancy where id=${id} for no key update`;
        }),
      ).resolves.toBeUndefined();
      await expect(
        probe.begin(async (tx) => {
          await tx`set local lock_timeout='100ms'`;
          await tx`select id from app.app_user where id=${who} for no key update`;
        }),
      ).rejects.toMatchObject({ code: '55P03' });
    } finally {
      release();
      await settled;
    }
    const [ownerResult, writeResult] = await settled;
    if (ownerResult.status === 'rejected') throw ownerResult.reason;
    if (writeResult.status === 'rejected') throw writeResult.reason;
    const refused = writeResult.value;
    expect(refused).toMatchObject({ status: 409, code: 'POSITION_INACTIVE' });
    expect(await counts(id)).toEqual({ events: 0, side: 0, audits: 0 });
  });
});

describe('source Postman cases on disposable CI-compatible seeds', () => {
  it('replays every fields A source request and script through the real route factory', async () => {
    const source = {
      APP_ENV: 'local',
      APP_URL: 'http://localhost:3000',
      NODE_ENV: 'test',
      DATABASE_URL: urls.runtime,
      DATABASE_MIGRATION_URL: urls.migration,
    };
    await seedDemo(source);
    await seedDemoVacancies(source);
    const cases = z
      .array(z.unknown())
      .parse(
        JSON.parse(readFileSync('tests/postman/cases/vacancies.json', 'utf8')),
      )
      .filter(
        (row) =>
          z.object({ name: z.string().startsWith('fields A:') }).safeParse(row)
            .success,
      )
      .map((row) =>
        z
          .object({
            operation: z.enum([
              'createVacancy',
              'updatePublishedVacancyFields',
            ]),
            name: z.string(),
            as: z.string().nullable(),
            params: z.object({ vacancyId: z.string() }).optional(),
            body: z.union([z.string(), z.record(z.string(), z.unknown())]),
            headers: z.record(z.string(), z.string().nullable()).optional(),
            status: z.number(),
            code: z.string().optional(),
            script: z.string().optional(),
            snapshot: z.string().optional(),
            sameAs: z.string().optional(),
            freshRateWindow: z.boolean().optional(),
          })
          .parse(row),
      );
    expect(cases).toHaveLength(15);
    await fixture.run(async (args) => {
      let identity: typeof args.identity | null = args.identity;
      const factory = createRouteFactory({
        db: () => args.ctx.db,
        clock: args.ctx.clock,
        appUrl: () => TEST_APP_URL,
        registry: createApiRegistry(),
        verifyIdentity: async () => identity,
      });
      const create = factory(
        {
          method: 'POST',
          path: '/vacancies',
          operationId: 'createVacancy',
          permission: 'vacancy.read',
          requireGrant: 'vacancy.create',
          idempotent: true,
          summary: 'CI seed replay',
          tags: ['Vacancies'],
          body: createVacancySchema,
          response: vacancyDetailSchema,
          successStatus: 201,
          errors: [403, 404, 409, 429],
        },
        (ctx, { body, idempotencyKey }) =>
          createVacancy(ctx, body, idempotencyKey),
      );
      const update = factory(
        {
          method: 'PATCH',
          path: '/vacancies/{vacancyId}/fields',
          operationId: 'updatePublishedVacancyFields',
          permission: 'vacancy.read',
          summary: 'CI seed replay',
          tags: ['Vacancies'],
          params: vacancyIdParamsSchema,
          body: updatePublishedVacancySchema,
          response: publishedVacancyUpdatedSchema,
          errors: [403, 404, 409, 429],
        },
        (ctx, { params, body }) =>
          updatePublishedVacancy(ctx, params.vacancyId, body),
      );
      const variables = new Map<string, string | number>([
        ['vacancy_run', randomUUID()],
        ['vacancy_gambling_vertical_id', DEMO_VERTICALS.gambling],
        [
          'vacancy_gambling_position_id',
          demoPositionId('gambling-media-buyer-facebook'),
        ],
      ]);
      const snapshots = new Map<string, unknown>();
      const replace = (text: string) =>
        text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
          const value = variables.get(key);
          if (value === undefined)
            throw new Error('Missing source-case variable');
          return String(value);
        });
      for (const c of cases) {
        if (c.freshRateWindow) args.at(new Date('2026-11-16T08:01:00Z'));
        const user =
          c.as === null ? undefined : API_USERS[c.as.replace(/_aal1$/, '')];
        if (c.as !== null && !user)
          throw new Error('Unknown source-case token');
        if (user) {
          const [seeded] = await args.ctx.db
            .select({ id: schema.appUser.id })
            .from(schema.appUser)
            .where(eq(schema.appUser.email, user.email));
          if (!seeded) throw new Error('Missing CI-seeded identity');
          await args.ctx.db
            .update(schema.appUser)
            .set({ authUserId: null })
            .where(eq(schema.appUser.authUserId, args.user.authUserId));
          await args.ctx.db
            .update(schema.appUser)
            .set({ authUserId: args.user.authUserId })
            .where(eq(schema.appUser.id, seeded.id));
          await args.ctx.db
            .update(schema.userSession)
            .set({ userId: seeded.id })
            .where(eq(schema.userSession.sessionId, args.user.sessionId));
          await args.markMfaVerified();
          identity = {
            ...args.identity,
            aal: user.totp && !c.as?.endsWith('_aal1') ? 'aal2' : 'aal1',
          };
        } else identity = null;
        const headers = new Headers({
          origin: TEST_APP_URL,
          'content-type': 'application/json',
          'x-csrf-protection': '1',
        });
        for (const [key, value] of Object.entries(c.headers ?? {})) {
          if (value === null) headers.delete(key);
          else headers.set(key, replace(value));
        }
        const id = c.params ? replace(c.params.vacancyId) : undefined;
        const creating = c.operation === 'createVacancy';
        const response = await (creating ? create : update)(
          new Request(
            `${TEST_APP_URL}/api/v1/vacancies${creating ? '' : `/${id}/fields`}`,
            {
              method: creating ? 'POST' : 'PATCH',
              headers,
              body: replace(
                typeof c.body === 'string' ? c.body : JSON.stringify(c.body),
              ),
            },
          ),
          {
            params: Promise.resolve(id === undefined ? {} : { vacancyId: id }),
          },
        );
        expect(response.status, c.name).toBe(c.status);
        const body: unknown = await response.json();
        if (c.code) expect(body, c.name).toMatchObject({ code: c.code });
        if (c.sameAs) expect(body, c.name).toEqual(snapshots.get(c.sameAs));
        if (c.snapshot) snapshots.set(c.snapshot, body);
        if (c.script)
          runInNewContext(
            readFileSync(`tests/postman/tests/${c.script}.js`, 'utf8'),
            {
              pm: {
                response: { json: () => body },
                collectionVariables: {
                  get: (key: string) => variables.get(key),
                  set: (key: string, value: string | number) =>
                    variables.set(key, value),
                },
                test: (_name: string, run: () => void) => run(),
                expect,
              },
            },
            { timeout: 1000 },
          );
      }
    });
  });
});

describe('history inserts are atomic with the field update', () => {
  it.each(['side', 'audit'] as const)(
    'a failed %s insert rolls back vacancy, version and all history',
    async (kind) => {
      const who = await actor(headRoles());
      const id = await world.addVacancy();
      const table = kind === 'side' ? 'entity_event_pii' : 'audit_log';
      await admin`create function app.test_published_history_failure() returns trigger language plpgsql as $$ begin raise exception 'published_history_failure'; end $$`;
      await admin.unsafe(
        `create trigger test_published_history_failure before insert on app.${table} for each row execute function app.test_published_history_failure()`,
      );
      try {
        await expect(
          updatePublishedVacancy(contextFor(db, who, headRoles()), id, input),
        ).rejects.toMatchObject({
          cause: { message: 'published_history_failure' },
        });
        expect(await state(id)).toMatchObject({ version: 1, headcount: 1 });
        expect(await counts(id)).toEqual({ events: 0, side: 0, audits: 0 });
      } finally {
        await admin.unsafe(
          `drop trigger test_published_history_failure on app.${table}`,
        );
        await admin`drop function app.test_published_history_failure()`;
      }
    },
  );
});
