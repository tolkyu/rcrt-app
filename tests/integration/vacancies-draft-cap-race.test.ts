import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { positionNameKey } from '../../lib/position-name';
import { VACANCY_DRAFT_LIMIT } from '../../lib/schemas/vacancy';
import * as schema from '../../server/db/schema';
import { createVacancy } from '../../server/services/vacancy';
import { cloneVacancy } from '../../server/services/vacancy-clone';
import {
  contextFor,
  problem,
  type Roles,
} from '../support/vacancy-write-harness';
import { WORLD_OPENED_AT } from '../support/vacancy-world';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const probe = connectTestDatabase(urls.migration);
const client = postgres(urls.runtime, { max: 8, prepare: false });
const db = drizzle(client, { schema });
let verticalId: string;
let positionId: string;
let roles: Roles;

beforeAll(async () => {
  verticalId = randomUUID();
  positionId = randomUUID();
  const owner = randomUUID();
  const name = `Ліміт чернеток ${verticalId.slice(0, 8)}`;
  roles = [{ role: 'RECRUITER', verticalId }];
  await admin`insert into app.vertical (id, name) values (${verticalId}, ${`Світ ${name}`})`;
  await admin`insert into app.app_user (id, email, full_name) values (${owner}, ${`${owner}@fixture.test`}, 'Власник позиції')`;
  await admin`insert into app.position (id, vertical_id, name, name_key, created_by)
    values (${positionId}, ${verticalId}, ${name}, ${positionNameKey(name)}, ${owner})`;
});
const authors: string[] = [];
afterAll(async () => {
  await admin`delete from app.idempotency_key where user_id = any(${authors}::uuid[])`;
  await admin`update app.vacancy set deleted_at = now(), deleted_by = created_by, delete_reason = 'Прибирання тесту гонки'
    where vertical_id = ${verticalId} and deleted_at is null`;
  await Promise.all([admin.end(), probe.end(), client.end()]);
});

async function authorWithDrafts(drafts: number) {
  const id = randomUUID();
  await admin`insert into app.app_user (id, email, full_name, activated_at) values (${id}, ${`${id}@fixture.test`}, 'Автор чернеток', now())`;
  await admin`insert into app.user_role (user_id, role, vertical_id) values (${id}, 'RECRUITER', ${verticalId})`;
  authors.push(id);
  for (let n = 0; n < drafts; n += 1)
    await admin`insert into app.vacancy (vertical_id, title, recruiter_initiated, status, created_by)
      values (${verticalId}, ${`Чернетка ${n}`}, true, 'DRAFT', ${id})`;
  return id;
}

async function sourceOf(authorId: string) {
  const id = randomUUID();
  await admin`insert into app.vacancy (id, vertical_id, position_id, title, recruiter_initiated, status, opened_at, created_by)
    values (${id}, ${verticalId}, ${positionId}, 'Джерело клону', true, 'OPEN', ${WORLD_OPENED_AT}, ${authorId})`;
  await admin`insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by) values (${id}, ${authorId}, ${authorId})`;
  return id;
}

const draftCount = async (authorId: string) =>
  (
    await admin`select count(*)::int as n from app.vacancy where created_by = ${authorId} and status = 'DRAFT' and deleted_at is null`
  )[0]!.n as number;
const keyCount = async (authorId: string) =>
  (
    await admin`select count(*)::int as n from app.idempotency_key where user_id = ${authorId}`
  )[0]!.n as number;

async function withQueuedWrites<T>(
  authorId: string,
  n: number,
  start: () => Promise<T>,
): Promise<T> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked: () => void = () => undefined;
  const holding = new Promise<void>((resolve) => {
    locked = resolve;
  });
  let holderPid = 0;
  const session = admin.begin(async (tx) => {
    const [backend] = await tx`select pg_backend_pid() as pid`;
    holderPid = backend!.pid as number;
    await tx`select id from app.app_user where id = ${authorId} for no key update`;
    locked();
    await held;
  });
  await holding;
  const running = start();
  const deadline = Date.now() + 10_000;
  for (;;) {
    const [row] = await probe`select count(*)::int as n from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'
        and state = 'active' and query ilike '%from "app"."app_user"%for share%'
        and ${holderPid} = any(pg_blocking_pids(pid))`;
    if ((row!.n as number) >= n) break;
    if (Date.now() > deadline) {
      release();
      await session;
      await running.catch(() => undefined);
      throw new Error('The writes never queued behind the author lock');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  release();
  await session;
  return running;
}

const draftBody = (title: string) =>
  ({ mode: 'DRAFT', verticalId, title }) as const;

describe('Draft cap races on committed rows [D112, STORY-VAC-05-1]', () => {
  it('two draft creations at cap-1 meet at the lock: exactly one succeeds, the loser is 409 and leaves no key', async () => {
    const author = await authorWithDrafts(VACANCY_DRAFT_LIMIT - 1);
    const ctx = () => contextFor(db, author, roles);
    const settled = await withQueuedWrites(author, 2, () =>
      Promise.allSettled([
        createVacancy(ctx(), draftBody('Гонка А'), randomUUID()),
        createVacancy(ctx(), draftBody('Гонка Б'), randomUUID()),
      ]),
    );
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = settled.find((r) => r.status === 'rejected')!;
    expect(await problem(Promise.reject(loser.reason))).toMatchObject({
      status: 409,
      code: 'DRAFT_LIMIT_REACHED',
    });
    expect(await draftCount(author)).toBe(VACANCY_DRAFT_LIMIT);
    expect(await keyCount(author)).toBe(1);
  });

  it('two clones at cap-1 meet at the lock: exactly one succeeds', async () => {
    const author = await authorWithDrafts(VACANCY_DRAFT_LIMIT - 1);
    const source = await sourceOf(author);
    const ctx = () => contextFor(db, author, roles);
    const settled = await withQueuedWrites(author, 2, () =>
      Promise.allSettled([
        cloneVacancy(ctx(), source, randomUUID()),
        cloneVacancy(ctx(), source, randomUUID()),
      ]),
    );
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = settled.find((r) => r.status === 'rejected')!;
    expect(await problem(Promise.reject(loser.reason))).toMatchObject({
      status: 409,
      code: 'DRAFT_LIMIT_REACHED',
    });
    expect(await draftCount(author)).toBe(VACANCY_DRAFT_LIMIT);
    expect(await keyCount(author)).toBe(1);
  });

  it('a clone and a draft creation at cap-1 share the one cap', async () => {
    const author = await authorWithDrafts(VACANCY_DRAFT_LIMIT - 1);
    const source = await sourceOf(author);
    const ctx = () => contextFor(db, author, roles);
    const settled = await withQueuedWrites(author, 2, () =>
      Promise.allSettled([
        cloneVacancy(ctx(), source, randomUUID()),
        createVacancy(ctx(), draftBody('Гонка змішана'), randomUUID()),
      ]),
    );
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = settled.find((r) => r.status === 'rejected')!;
    expect(await problem(Promise.reject(loser.reason))).toMatchObject({
      status: 409,
      code: 'DRAFT_LIMIT_REACHED',
    });
    expect(await draftCount(author)).toBe(VACANCY_DRAFT_LIMIT);
  });
});
