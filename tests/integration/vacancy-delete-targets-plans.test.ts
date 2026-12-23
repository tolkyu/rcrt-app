import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import { vacancyWorkWhere } from '../../server/authz/vacancy-scope';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import { listMoveTargets } from '../../server/repositories/vacancy-delete';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  await db.admin`vacuum (analyze) app.vacancy`;
}, 300_000);
afterAll(() => db.drop());

describe('move targets plan at PERF-01 volume [ARCH-03, ADR-024 §19.6]', () => {
  it('reads the targets of one position through vacancy_position_open_idx', async () => {
    const [source] = await db.admin<
      { id: string; position_id: string }[]
    >`select id, position_id from app.vacancy
      where vertical_id = ${perfVerticalId(0)} and status = 'OPEN'
        and deleted_at is null and position_id is not null
      order by id limit 1`;
    const captured: { query: string; params: unknown[] }[] = [];
    const orm = drizzle(db.runtime, {
      schema,
      logger: {
        logQuery: (query, params) => {
          captured.push({ query, params });
        },
      },
    });
    const auth = buildAuthContext({
      userId: perfUserId(0, 'HEAD_RECRUITER') as UserId,
      roles: [{ role: 'HEAD_RECRUITER', verticalId: perfVerticalId(0) }],
      aal: 'aal1',
      timezone: 'Europe/Kyiv',
    });
    await listMoveTargets(orm, {
      scope: vacancyWorkWhere(auth),
      sourceId: source!.id,
      positionId: source!.position_id,
      verticalId: perfVerticalId(0),
    });
    expect(captured).toHaveLength(1);
    const { query, params } = captured[0]!;
    const rows = await db.runtime.unsafe(
      `explain (analyze, format json) ${query}`,
      params as ParameterOrJSON<never>[],
    );
    const plan = JSON.stringify(rows[0]!['QUERY PLAN']);
    expect(plan).toContain('vacancy_position_open_idx');
    expect(plan).not.toContain(
      '"Node Type":"Seq Scan","Parallel Aware":false,"Async Capable":false,"Relation Name":"vacancy"',
    );
  });
});
