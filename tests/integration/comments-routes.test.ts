import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DELETE, PATCH } from '../../app/api/v1/comments/[commentId]/route';
import {
  GET,
  POST,
} from '../../app/api/v1/applications/[applicationId]/comments/route';
import {
  commentPageSchema,
  commentSchema,
  mentionableSchema,
} from '../../lib/schemas/comment';
import { GET as MENTIONABLE } from '../../app/api/v1/applications/[applicationId]/mentionable/route';
import * as schema from '../../server/db/schema';
import { demoId } from '../../server/db/seed/index';
import { TEST_APP_URL } from '../support/auth-fakes';
import {
  apiRequest as request,
  captureLogs,
  createRouteDatabase,
  signInIdentity,
} from './route-session';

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
let db: Awaited<ReturnType<typeof createRouteDatabase>>;
let applicationId: string;
let logs: ReturnType<typeof captureLogs>;

async function signIn(email: string) {
  holder.identity = await signInIdentity(db, email);
}

const onApplication = () => ({
  params: Promise.resolve({ applicationId }),
});
const comments = () => `/applications/${applicationId}/comments`;

beforeAll(async () => {
  process.env.APP_URL = TEST_APP_URL;
  db = await createRouteDatabase();
  holder.db = drizzle(db.runtime, { schema });
  const [app] = await db.admin<{ id: string }[]>`
    select a.id from app.application a join app.candidate c on c.id = a.candidate_id
    where a.owner_id = ${demoId('user:recruiter1.gambling@demo')}
      and a.stage = 'IN_WORK' and a.deleted_at is null and c.deleted_at is null
    order by a.id limit 1`;
  applicationId = app!.id;
  logs = captureLogs();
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
    expect(logs.count()).toBeGreaterThan(0);
    expect(logs.text()).not.toContain(MARKER);
  });

  it('offers people, counts a duplicate once and keeps q and names out of logs, audit and events', async () => {
    await signIn('head.recruiter.gambling@demo');
    await signIn('recruiter1.gambling@demo');
    const path = `/applications/${applicationId}/mentionable`;
    const listed = await MENTIONABLE(request('GET', path), onApplication());
    expect(listed.status).toBe(200);
    const [person] = mentionableSchema.parse(await listed.json()).items;
    const q = 'ШУКАНЕ-ІМЯ-5521';
    const none = await MENTIONABLE(
      request('GET', `${path}?q=${encodeURIComponent(q)}`),
      onApplication(),
    );
    expect(mentionableSchema.parse(await none.json()).items).toEqual([]);
    const long = await MENTIONABLE(
      request('GET', `${path}?q=${'a'.repeat(101)}`),
      onApplication(),
    );
    expect(long.status).toBe(400);
    const created = await POST(
      request(
        'POST',
        comments(),
        {
          body: 'згадка',
          mentionIds: [person!.userId, person!.userId.toUpperCase()],
        },
        randomUUID(),
      ),
      onApplication(),
    );
    expect(created.status).toBe(201);
    const comment = commentSchema.parse(await created.json());
    expect(comment.mentions).toEqual([
      { userId: person!.userId, fullName: person!.fullName },
    ]);
    const [leaks] = await db.admin<{ n: number }[]>`select (
      (select count(*) from app.entity_event t where t::text like ${`%${person!.fullName}%`} and t.type like 'comment.%') +
      (select count(*) from app.audit_log t where t::text like ${`%${person!.fullName}%`} and t.action like 'comment.%') +
      (select count(*) from app.change_feed t where t::text like ${`%${q}%`}) +
      (select count(*) from app.audit_log t where t::text like ${`%${q}%`}) +
      (select count(*) from app.entity_event t where t::text like ${`%${q}%`})
    )::int as n`;
    expect(leaks!.n).toBe(0);
    for (const secret of [q, encodeURIComponent(q), person!.fullName])
      expect(logs.text()).not.toContain(secret);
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
      MENTIONABLE(
        request('GET', `/applications/${applicationId}/mentionable`),
        onApplication(),
      ),
    ]);
    expect(responses.map((response) => response.status)).toEqual([
      404, 404, 404, 404, 404,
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
