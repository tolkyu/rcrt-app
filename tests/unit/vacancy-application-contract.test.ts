import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pg-proxy';
import {
  ACTIVE_APPLICATION_STAGES,
  APPLICATION_STAGES,
} from '@/lib/candidate-options';
import {
  vacancyApplicationItemSchema,
  vacancyApplicationPageSchema,
  vacancyApplicationQuerySchema,
  vacancyStageCountsSchema,
} from '@/lib/schemas/vacancy-application';
import { vacancyApplicationStateWhere } from '@/server/authz/candidate-scope';
import { vacancyApplicationReadWhere } from '@/server/authz/candidate-scope';
import {
  countVisibleByStage,
  readStageCounters,
} from '@/server/repositories/vacancy-stage-count';
import { roleContext, ME } from './authz/fixtures';

const id = '11111111-1111-4111-8111-111111111111';
const item = {
  id,
  candidate: { id: null, number: '123', fullName: null },
  stage: 'NEW',
  owner: { id, fullName: 'Owner', isActive: false },
  lastActivityAt: '2026-12-12T12:00:00.000Z',
};
const counts = {
  stages: ACTIVE_APPLICATION_STAGES.map((stage) => ({ stage, count: 0 })),
  closed: 0,
};

describe('vacancy application contact-free contract', () => {
  it('builds keyed scoped live grouping and keeps counter reads separate', async () => {
    const queries: { sql: string; params: unknown[] }[] = [];
    const db = drizzle(async (sql, params) => {
      queries.push({ sql, params });
      return { rows: [] };
    });
    await countVisibleByStage(
      db,
      id,
      vacancyApplicationReadWhere(roleContext('RECRUITER')),
    );
    await readStageCounters(db, id);
    expect(queries).toHaveLength(2);
    const live = queries[0];
    expect(live?.sql).toContain('group by');
    expect(live?.sql).toContain('"application"."deleted_at" is null');
    expect(live?.sql).toContain('"application"."vacancy_id" = $');
    expect(live?.params).toContain(id);
    expect(live?.params).toContain(ME);
    expect(queries[1]?.sql).toContain('"vacancy_stage_count"');
    expect(queries[1]?.params).toEqual([id]);
  });
  it('defaults to active and accepts closed with a sealed cursor', () => {
    expect(vacancyApplicationQuerySchema.parse({})).toEqual({
      state: 'active',
    });
    expect(
      vacancyApplicationQuerySchema.parse({
        state: 'closed',
        cursor: 'abc_123',
      }).state,
    ).toBe('closed');
    for (const value of [
      { state: 'all' },
      { limit: 500 },
      { cursor: 'a b' },
      { cursor: '' },
      { cursor: 'a'.repeat(161) },
    ])
      expect(vacancyApplicationQuerySchema.safeParse(value).success).toBe(
        false,
      );
  });
  it('permits a removed name and unavailable card link without contacts', () => {
    expect(vacancyApplicationItemSchema.parse(item)).toEqual(item);
    expect(
      vacancyApplicationPageSchema.parse({ items: [item], nextCursor: null })
        .items,
    ).toHaveLength(1);
  });
  it.each(['email', 'phone', 'telegram', 'expectedSalary', 'contacts'])(
    'refuses %s on the row and candidate rather than leaking it through a contract',
    (field) => {
      expect(
        vacancyApplicationItemSchema.safeParse({ ...item, [field]: 'private' })
          .success,
      ).toBe(false);
      expect(
        vacancyApplicationItemSchema.safeParse({
          ...item,
          candidate: { ...item.candidate, [field]: 'private' },
        }).success,
      ).toBe(false);
    },
  );
  it('refuses unscoped totals and oversized pages', () => {
    expect(
      vacancyApplicationPageSchema.safeParse({
        items: [],
        nextCursor: null,
        total: 500,
      }).success,
    ).toBe(false);
    expect(
      vacancyApplicationPageSchema.safeParse({
        items: Array.from({ length: 26 }, () => item),
        nextCursor: null,
      }).success,
    ).toBe(false);
    expect(
      vacancyApplicationPageSchema.safeParse({ items: [], nextCursor: 'x y' })
        .success,
    ).toBe(false);
    expect(
      vacancyStageCountsSchema.safeParse({ ...counts, total: 500 }).success,
    ).toBe(false);
  });
  it('accepts probation only on the probation stage', () => {
    const probation = {
      day: 2,
      length: 30,
      daysLeft: 28,
      phase: 'RUNNING',
    };
    expect(
      vacancyApplicationItemSchema.safeParse({ ...item, probation }).success,
    ).toBe(false);
    expect(
      vacancyApplicationItemSchema.safeParse({
        ...item,
        stage: 'PROBATION',
        probation,
      }).success,
    ).toBe(true);
  });
  it('requires ordered distinct active counts and non-negative integers', () => {
    expect(vacancyStageCountsSchema.parse(counts)).toEqual(counts);
    for (const value of [
      { ...counts, closed: -1 },
      { ...counts, closed: 0.5 },
      { ...counts, stages: counts.stages.slice(1) },
      {
        ...counts,
        stages: counts.stages.map(() => ({ stage: 'NEW', count: 1 })),
      },
      { ...counts, stages: [...counts.stages].reverse() },
      {
        ...counts,
        stages: counts.stages.map((row) => ({ ...row, count: -1 })),
      },
    ])
      expect(vacancyStageCountsSchema.safeParse(value).success).toBe(false);
  });
  it('uses the canonical active-stage set for complementary SQL filters including both probation outcomes', () => {
    const dialect = new PgDialect();
    const active = dialect.sqlToQuery(vacancyApplicationStateWhere('active'));
    const closed = dialect.sqlToQuery(vacancyApplicationStateWhere('closed'));
    expect(active.params).toEqual(ACTIVE_APPLICATION_STAGES);
    expect(closed.params).toEqual(active.params);
    expect(active.sql).toContain(' in (');
    expect(closed.sql).toContain(' not in (');
    for (const stage of APPLICATION_STAGES)
      expect(active.params.includes(stage)).toBe(
        ![
          'REJECTED',
          'WITHDRAWN',
          'PROBATION_PASSED',
          'PROBATION_FAILED',
        ].includes(stage),
      );
  });
});
