import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DELETE, PATCH } from '../../app/api/v1/comments/[commentId]/route';
import {
  GET,
  POST,
} from '../../app/api/v1/applications/[applicationId]/comments/route';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { commentPageSchema, commentSchema } from '../../lib/schemas/comment';
import type { VerifiedIdentity } from '../../server/context/identity';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { demoId, seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { logger } from '../../server/observability/logger';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createTemporaryDatabase } from './temporary-database';

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  identity: null as unknown,
}));

vi.mock('../../server/context/app', () => ({
  appContextDependencies: {
    db: () => holder.db,
    clock: { now: () => new Date('2026-11-16T08:00:00Z') },
    verifyIdentity: async () => holder.identity,
  },
}));

const MARKER = 'СЕКРЕТНИЙ-МАРКЕР-7731';
let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let applicationId: string;
const logged: unknown[] = [];
const output: string[] = [];

async function signIn(email: string) {
  const userId = demoId(`user:${email}`);
  const sessionId = randomUUID();
  const now = fixedClock(new Date(FIXED_CLOCK_ISO)).now();
  const [user] = await db.admin<{ authUserId: string }[]>`
    update app.app_user set auth_user_id = coalesce(auth_user_id, ${randomUUID()}),
      activated_at = coalesce(activated_at, now())
    where id = ${userId} returning auth_user_id as "authUserId"`;
  await drizzle(db.runtime, { schema }).insert(schema.userSession).values({
    userId,
    sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
  });
  await db.admin`insert into auth.sessions (id, user_id)
    values (${sessionId}, ${user!.authUserId})`;
  holder.identity = {
    authUserId: user!.authUserId,
    sessionId,
    aal: 'aal1',
  } satisfies VerifiedIdentity;
}

const request = (method: string, path: string, body?: unknown, key?: string) =>
  new Request(`${TEST_APP_URL}/api/v1${path}`, {
    method,
    headers: {
      origin: TEST_APP_URL,
      'content-type': 'application/json',
      'x-csrf-protection': '1',
      ...(key ? { 'idempotency-key': key } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const onApplication = () => ({
  params: Promise.resolve({ applicationId }),
});
const comments = () => `/applications/${applicationId}/comments`;

beforeAll(async () => {
  process.env.APP_URL = TEST_APP_URL;
  db = await createTemporaryDatabase(async (admin) => {
    await admin`create schema auth`;
    await admin`revoke all on schema auth from public`;
    await admin`create table auth.sessions (
      id uuid primary key,
      user_id uuid not null,
      not_after timestamptz,
      created_at timestamptz not null default now()
    )`;
    await admin`create table auth.mfa_factors (
      id uuid primary key,
      user_id uuid not null,
      factor_type text not null,
      status text not null,
      secret text
    )`;
  });
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  holder.db = drizzle(db.runtime, { schema });
  const [app] = await db.admin<{ id: string }[]>`
    select a.id from app.application a join app.candidate c on c.id = a.candidate_id
    where a.owner_id = ${demoId('user:recruiter1.gambling@demo')}
      and a.stage = 'IN_WORK' and a.deleted_at is null and c.deleted_at is null
    order by a.id limit 1`;
  applicationId = app!.id;
  for (const level of ['info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => {
      output.push(String(chunk));
      return write(String(chunk));
    }) as typeof stream.write);
  }
}, 300_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await db.drop();
});

describe('comment routes [CAND-04, ADR-027 §8]', () => {
  it('serves create, list, edit and delete and keeps the text in revisions only', async () => {
    await signIn('recruiter1.gambling@demo');
    const key = randomUUID();
    const created = await POST(
      request('POST', comments(), { body: `${MARKER} один` }, key),
      onApplication(),
    );
    expect(created.status).toBe(201);
    const comment = commentSchema.parse(await created.json());
    const replay = await POST(
      request('POST', comments(), { body: `${MARKER} один` }, key),
      onApplication(),
    );
    expect(commentSchema.parse(await replay.json()).id).toBe(comment.id);

    const listed = await GET(request('GET', comments()), onApplication());
    expect(listed.status).toBe(200);
    expect(
      commentPageSchema.parse(await listed.json()).items.map((c) => c.id),
    ).toContain(comment.id);

    const on = { params: Promise.resolve({ commentId: comment.id }) };
    const path = `/comments/${comment.id}`;
    const invalid = await PATCH(
      request('PATCH', path, {
        expectedVersion: 1,
        body: `${MARKER} два`,
        mentionIds: [randomUUID()],
      }),
      on,
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.text()).not.toContain(MARKER);
    const edited = await PATCH(
      request('PATCH', path, { expectedVersion: 1, body: `${MARKER} два` }),
      on,
    );
    expect(edited.status).toBe(200);
    const stale = await DELETE(
      request('DELETE', `${path}?expectedVersion=1`),
      on,
    );
    expect(stale.status).toBe(409);
    const deleted = await DELETE(
      request('DELETE', `${path}?expectedVersion=2`),
      on,
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.text()).not.toContain(MARKER);

    const [leaks] = await db.admin<{ n: number }[]>`select (
      (select count(*) from app.entity_event t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.entity_event_pii t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.audit_log t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.change_feed t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.idempotency_key t where t::text like ${`%${MARKER}%`})
    )::int as n`;
    expect(leaks!.n).toBe(0);
    const audit = await db.admin<
      { action: string; before: unknown; after: unknown; details: unknown }[]
    >`select action, before, after, details from app.audit_log
      where entity_id = ${comment.id} order by id`;
    expect(audit.map((row) => row.action)).toEqual([
      'comment.added',
      'comment.edited',
      'comment.deleted',
    ]);
    for (const row of audit)
      expect([row.before, row.after, row.details]).toEqual([null, null, null]);
    const feed = await db.admin<{ kind: string; entityId: string }[]>`
      select kind, entity_id as "entityId" from app.change_feed
      where entity_type = 'comment' order by id`;
    expect(feed.map((row) => row.kind)).toEqual([
      'created',
      'updated',
      'deleted',
    ]);
    expect(feed.every((row) => row.entityId === applicationId)).toBe(true);
    expect(logged.length).toBeGreaterThan(0);
    expect(JSON.stringify(logged) + output.join('')).not.toContain(MARKER);
  });

  it('answers 404 to Finance on every route', async () => {
    await signIn('recruiter1.gambling@demo');
    const created = commentSchema.parse(
      await (
        await POST(
          request('POST', comments(), { body: 'фінанси' }, randomUUID()),
          onApplication(),
        )
      ).json(),
    );
    await signIn('finance@demo');
    const on = { params: Promise.resolve({ commentId: created.id }) };
    const path = `/comments/${created.id}`;
    const responses = await Promise.all([
      GET(request('GET', comments()), onApplication()),
      POST(
        request('POST', comments(), { body: 'ні' }, randomUUID()),
        onApplication(),
      ),
      PATCH(request('PATCH', path, { expectedVersion: 1, body: 'ні' }), on),
      DELETE(request('DELETE', `${path}?expectedVersion=1`), on),
    ]);
    expect(responses.map((response) => response.status)).toEqual([
      404, 404, 404, 404,
    ]);
  });

  it.each([
    ['spaces only', '   '],
    ['over 2000 characters', 'а'.repeat(2001)],
  ])('refuses %s', async (_name, body) => {
    await signIn('recruiter1.gambling@demo');
    const response = await POST(
      request('POST', comments(), { body }, randomUUID()),
      onApplication(),
    );
    expect(response.status).toBe(400);
  });
});
