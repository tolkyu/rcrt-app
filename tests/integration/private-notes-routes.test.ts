import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GET,
  POST,
} from '../../app/api/v1/candidates/[candidateId]/private-notes/route';
import { DELETE, PATCH } from '../../app/api/v1/private-notes/[noteId]/route';
import {
  privateNoteListSchema,
  privateNoteSchema,
} from '../../lib/schemas/private-note';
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

const MARKER = 'СЕКРЕТНИЙ-МАРКЕР-5519';
let db: Awaited<ReturnType<typeof createRouteDatabase>>;
let candidateId: string;
let logs: ReturnType<typeof captureLogs>;

async function signIn(email: string) {
  holder.identity = await signInIdentity(db, email);
}

const onCandidate = () => ({ params: Promise.resolve({ candidateId }) });
const notes = () => `/candidates/${candidateId}/private-notes`;
const onNote = (noteId: string) => ({ params: Promise.resolve({ noteId }) });
const create = (body: string, key: string = randomUUID()) =>
  POST(request('POST', notes(), { body }, key), onCandidate());

beforeAll(async () => {
  process.env.APP_URL = TEST_APP_URL;
  db = await createRouteDatabase();
  holder.db = drizzle(db.runtime, { schema });
  const [row] = await db.admin<{ id: string }[]>`
    select id from app.candidate
    where owner_id = ${demoId('user:recruiter1.gambling@demo')}
      and deleted_at is null order by id limit 1`;
  candidateId = row!.id;
  await db.admin`delete from app.private_note`;
  logs = captureLogs();
}, 300_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await db.drop();
});

describe('private note routes [CAND-07, D192, ADR-027 §8]', () => {
  it('serves the four routes and leaks the text nowhere else', async () => {
    await signIn('recruiter1.gambling@demo');
    const before = await db.admin<{ n: number }[]>`select (
      (select count(*) from app.entity_event) +
      (select count(*) from app.change_feed))::int as n`;
    const key = randomUUID();
    const created = await create(`${MARKER} один`, key);
    expect(created.status).toBe(201);
    const note = privateNoteSchema.parse(await created.json());
    const replay = await create(`${MARKER} один`, key);
    expect(privateNoteSchema.parse(await replay.json()).id).toBe(note.id);

    const listed = await GET(request('GET', notes()), onCandidate());
    expect(listed.status).toBe(200);
    expect(
      privateNoteListSchema.parse(await listed.json()).items.map((n) => n.id),
    ).toEqual([note.id]);

    const path = `/private-notes/${note.id}`;
    const edited = await PATCH(
      request('PATCH', path, { expectedVersion: 1, body: `${MARKER} два` }),
      onNote(note.id),
    );
    expect(edited.status).toBe(200);
    const stale = await DELETE(
      request('DELETE', `${path}?expectedVersion=1`),
      onNote(note.id),
    );
    expect(stale.status).toBe(409);
    expect(await stale.text()).not.toContain(MARKER);
    const deleted = await DELETE(
      request('DELETE', `${path}?expectedVersion=2`),
      onNote(note.id),
    );
    expect(deleted.status).toBe(200);

    const [after] = await db.admin<{ n: number }[]>`select (
      (select count(*) from app.entity_event) +
      (select count(*) from app.change_feed))::int as n`;
    expect(after!.n).toBe(before[0]!.n);
    const [leaks] = await db.admin<{ n: number }[]>`select (
      (select count(*) from app.entity_event t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.entity_event_pii t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.audit_log t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.change_feed t where t::text like ${`%${MARKER}%`}) +
      (select count(*) from app.idempotency_key t where t::text like ${`%${MARKER}%`})
    )::int as n`;
    expect(leaks!.n).toBe(0);
    const audit = await db.admin<
      {
        action: string;
        candidateId: string;
        before: unknown;
        after: unknown;
        details: unknown;
      }[]
    >`select action, candidate_id as "candidateId", before, after, details
      from app.audit_log where entity_id = ${note.id} order by id`;
    expect(audit.map((row) => row.action)).toEqual([
      'private_note.added',
      'private_note.edited',
      'private_note.deleted',
    ]);
    for (const row of audit)
      expect([row.candidateId, row.before, row.after, row.details]).toEqual([
        candidateId,
        null,
        null,
        null,
      ]);
    expect(logs.count()).toBeGreaterThan(0);
    expect(logs.text()).not.toContain(MARKER);
  });

  it.each([
    ['finance@demo', [404, 404, 404, 404]],
    ['recruiter.crypto@demo', [404, 404, 404, 404]],
    ['head.recruiter.gambling@demo', [200, 201, 404, 404]],
  ])('answers %s on another author’s note', async (email, expected) => {
    await signIn('recruiter1.gambling@demo');
    const note = privateNoteSchema.parse(await (await create(MARKER)).json());
    await signIn(email);
    const path = `/private-notes/${note.id}`;
    const listed = await GET(request('GET', notes()), onCandidate());
    expect(await listed.text()).not.toContain(MARKER);
    const responses = [
      listed,
      await create('своя'),
      await PATCH(
        request('PATCH', path, { expectedVersion: 1, body: 'ні' }),
        onNote(note.id),
      ),
      await DELETE(
        request('DELETE', `${path}?expectedVersion=1`),
        onNote(note.id),
      ),
    ];
    expect(responses.map((response) => response.status)).toEqual(expected);
  });

  it.each([
    ['spaces only', '   '],
    ['over 2000 characters', 'а'.repeat(2001)],
  ])('refuses %s', async (_name, body) => {
    await signIn('recruiter1.gambling@demo');
    expect((await create(body)).status).toBe(400);
  });

  it('limits candidate writes per user', async () => {
    await signIn('recruiter1.gambling@demo');
    const statuses: number[] = [];
    for (let index = 0; index < 31; index += 1)
      statuses.push((await create(`n${index}`)).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
