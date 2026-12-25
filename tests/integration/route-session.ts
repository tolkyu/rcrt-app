import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { vi } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import type { VerifiedIdentity } from '../../server/context/identity';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { demoId, seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { logger } from '../../server/observability/logger';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createTemporaryDatabase } from './temporary-database';

export async function createRouteDatabase() {
  const db = await createTemporaryDatabase(async (admin) => {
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
  return db;
}

export async function signInIdentity(
  db: Awaited<ReturnType<typeof createRouteDatabase>>,
  email: string,
): Promise<VerifiedIdentity> {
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
  return { authUserId: user!.authUserId, sessionId, aal: 'aal1' };
}

export const apiRequest = (
  method: string,
  path: string,
  body?: unknown,
  key?: string,
) =>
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

export function captureLogs() {
  const logged: unknown[] = [];
  const output: string[] = [];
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
  return {
    count: () => logged.length,
    text: () => JSON.stringify(logged) + output.join(''),
  };
}
