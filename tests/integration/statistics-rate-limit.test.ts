import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { listStatisticsOptions } from '../../server/services/statistics';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;
let db: RequestContext['db'];
let world: VacancyWorld;

beforeAll(async () => {
  database = await createTemporaryDatabase();
  client = postgres(database.source.DATABASE_URL, { max: 1, prepare: false });
  db = drizzle(client, { schema });
  world = await createVacancyWorld(database.admin);
}, 180_000);
afterAll(async () => {
  await client?.end();
  await database?.drop();
});

function context(
  name: 'recA' | 'recB',
  at = '2026-12-29T10:00:00Z',
): RequestContext {
  return {
    db,
    auth: buildAuthContext({
      userId: world.users[name] as UserId,
      roles: world.roles[name],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2',
    },
    clock: fixedClock(new Date(at)),
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}

it('limits statistics to 120 reads per user per minute without blocking a different user or next minute [ADR-033]', async () => {
  await listStatisticsOptions(context('recA'));
  await database.admin`update app.rate_limit_bucket set count = 120`;
  await expect(listStatisticsOptions(context('recA'))).rejects.toMatchObject({
    status: 429,
    code: 'RATE_LIMITED',
    retryAfterSeconds: 60,
  });
  await expect(listStatisticsOptions(context('recB'))).resolves.toHaveProperty(
    'verticals',
  );
  await expect(
    listStatisticsOptions(context('recA', '2026-12-29T10:01:00Z')),
  ).resolves.toHaveProperty('verticals');
});
