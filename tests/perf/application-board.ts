import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect } from 'vitest';
import {
  applicationBoardSchema,
  boardQuerySchema,
} from '../../lib/schemas/application-board';
import { perfUserId, perfVerticalId } from '../../server/db/seed/perf';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { listApplicationBoard } from '../../server/services/application-board';
import { candidateContextFactory } from '../integration/candidate-context';
import type { createTemporaryDatabase } from '../integration/temporary-database';

export async function measureApplicationBoardRoute(
  db: Awaited<ReturnType<typeof createTemporaryDatabase>>,
  role: 'HEAD_RECRUITER' | 'RECRUITER' | 'TEAM_LEAD',
  mine = false,
) {
  const authUserId = randomUUID();
  const sessionId = randomUUID();
  const userId = perfUserId(0, role);
  const context = candidateContextFactory(() => db.runtime)('admin@demo', {
    as: userId,
    roles: [{ role, verticalId: perfVerticalId(0) }],
  });
  const at = context.clock.now();
  await db.admin`update app.app_user set auth_user_id = ${authUserId}, activated_at = ${at} where id = ${userId}`;
  await db.admin`insert into auth.sessions (id, user_id, created_at) values (${sessionId}, ${authUserId}, ${at})`;
  await db.admin`insert into app.user_session (session_id, user_id, method, started_at, last_seen_at) values (${sessionId}, ${userId}, 'MAGIC_LINK', ${at}, ${at})`;
  const defineRoute = createRouteFactory({
    db: () => context.db,
    clock: context.clock,
    appUrl: () => 'http://localhost:3100',
    registry: createApiRegistry(),
    verifyIdentity: async () => ({ authUserId, sessionId, aal: 'aal1' }),
  });
  const handler = defineRoute(
    {
      method: 'GET',
      path: '/applications/board',
      operationId: 'listApplicationBoard',
      permission: 'application.read',
      tags: ['Applications'],
      summary: 'Board perf fixture',
      query: boardQuerySchema,
      response: applicationBoardSchema,
      errors: [404],
    },
    (ctx, { query }) => listApplicationBoard(ctx, query),
  );
  const samples: number[] = [];
  let warmupDiscardedMs = 0;
  for (let sample = 0; sample <= 30; sample += 1) {
    const response = await handler(
      new Request(
        `http://localhost:3100/api/v1/applications/board?verticalId=${perfVerticalId(0)}&mine=${mine}`,
        { headers: { 'X-Activity': 'background' } },
      ),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(200);
    const timing = /^app;dur=(\d+(?:\.\d+)?)$/u.exec(
      response.headers.get('Server-Timing') ?? '',
    );
    if (!timing) throw new Error('Missing board Server-Timing');
    if (sample === 0) warmupDiscardedMs = Number(timing[1]);
    else samples.push(Number(timing[1]));
    applicationBoardSchema.parse(await response.json());
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const p95 = sorted[Math.ceil(samples.length * 0.95) - 1];
  const report = {
    candidates: 50000,
    role,
    mine,
    warmupDiscardedMs,
    samples,
    p95,
    includes:
      'principal/session lookup, scoped query, action derivation, schema validation and JSON response; fixture identity verifier; no Next middleware, JWT verification or network latency',
  };
  const reportDir = `.cache/p3-s9-board-read/${process.env.S9_PLAN_RUN ?? 'perf'}`;
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(
    `${reportDir}/50000-${role}${mine ? '-mine' : ''}-server-perf.json`,
    JSON.stringify(report, null, 2),
  );
  console.log(`BOARD server P95 50000 ${role}: ${p95} ms; 30 samples`);
  expect(p95).toBeDefined();
  expect(p95).toBeLessThan(150);
}
