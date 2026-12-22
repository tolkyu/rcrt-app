import { afterAll, beforeAll, describe, it } from 'vitest';
import { seedPerf } from '../../server/db/seed/perf';
import { createTemporaryDatabase } from '../integration/temporary-database';
import { measureApplicationBoardRoute } from './application-board';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
beforeAll(async () => {
  db = await createTemporaryDatabase(async (admin) => {
    await admin`create schema auth`;
    await admin`create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz, created_at timestamptz not null default now())`;
  });
  await seedPerf(db.source);
});
afterAll(async () => {
  await db?.drop();
});

describe('board server P95 [PERF-02, 50k seed, isolated perf run]', () => {
  it.each(['HEAD_RECRUITER', 'RECRUITER', 'TEAM_LEAD'] as const)(
    '%s remains below 150 ms',
    async (role) => {
      await measureApplicationBoardRoute(db, role);
    },
  );
});
