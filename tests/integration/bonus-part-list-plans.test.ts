import { drizzle } from 'drizzle-orm/postgres-js';
import postgres, { type ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BonusPartListQuery } from '../../lib/schemas/bonus-parts';
import { buildAuthContext } from '../../server/authz/context';
import type { BuiltinRole, UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  perfId,
  seedPerf,
} from '../../server/db/seed/perf';
import { fixedClock } from '../../server/domain/clock';
import { listBonusPartsFor } from '../../server/services/bonus-parts';
import { createTemporaryDatabase } from './temporary-database';

const PARTS = 20_000;
const BUDGET_MS = 150;
let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  await db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`insert into app.bonus_part (application_id, vertical_id, kind,
        amount_minor, state, expected_on, earned_on, recipient_id, cancelled_at,
        payout_month, paid_at, paid_by)
      select a.id, a.vertical_id, k.kind, 50000, s.state,
        date '2026-01-01' + (s.n % 700),
        case when s.state in ('EARNED','PAID') then date '2026-01-01' + (s.n % 700) end,
        case when s.state <> 'PLANNED' then a.owner_id end,
        case when s.state = 'CANCELLED' then now() end,
        case when s.state = 'PAID' then date '2026-12-01' end,
        case when s.state = 'PAID' then now() end,
        case when s.state = 'PAID' then ${perfUserId(0, 'ADMIN')}::uuid end
      from (select id, vertical_id, owner_id, row_number() over (order by id)::int as n
        from app.application order by id limit ${PARTS / 2}) a
      cross join (values ('DAY_30'), ('PASS')) k(kind)
      cross join lateral (select a.n,
        (array['PLANNED','EARNED','PAID','PAID','PAID','CANCELLED'])[a.n % 6 + 1] as state) s
      where a.owner_id <> ${perfUserId(0, 'ADMIN')}`;
  });
  await db.admin`vacuum (analyze) app.bonus_part`;
  await db.admin`vacuum (analyze) app.application`;
  client = postgres(db.source.DATABASE_URL, { max: 2, prepare: false });
}, 600_000);
afterAll(async () => {
  await client.end();
  await db.drop();
});

const SUBJECTS: readonly [string, BuiltinRole, string, string | null][] = [
  ['Admin', 'ADMIN', perfUserId(0, 'ADMIN'), null],
  ['Finance', 'FINANCE', perfUserId(0, 'ADMIN'), null],
  [
    'Head Recruiter',
    'HEAD_RECRUITER',
    perfUserId(0, 'HEAD_RECRUITER'),
    perfVerticalId(0),
  ],
  ['Recruiter', 'RECRUITER', perfUserId(0, 'RECRUITER', 0), perfVerticalId(0)],
];

describe(`bonus parts plans with ${PARTS} parts [BONUS-14, PERF-02]`, () => {
  it.each(SUBJECTS)(
    'reads the list and the totals of the %s within budget, one statement each',
    async (_label, role, userId, verticalId) => {
      const statements: { query: string; params: unknown[] }[] = [];
      const orm = drizzle(client, {
        schema,
        logger: {
          logQuery: (query, params) => void statements.push({ query, params }),
        },
      });
      const ctx = {
        auth: buildAuthContext({
          userId: userId as UserId,
          roles: [{ role, verticalId }],
          aal: 'aal2',
          timezone: 'Europe/Kyiv',
        }),
        db: orm,
        clock: fixedClock(new Date('2026-12-29T10:00:00Z')),
      } as unknown as RequestContext;
      let cursor: string | undefined;
      const queries: readonly [string, BonusPartListQuery][] = [
        ['default', { limit: 1 }],
        ['cursor', {}],
        ['payout month', { payoutMonth: '2026-12' }],
        ['position', { positionId: perfId('position:0:0') }],
        ['recipient', { recipientId: perfUserId(0, 'RECRUITER', 0) }],
      ];
      for (const [label, filters] of queries) {
        statements.length = 0;
        const { items, nextCursor } = await listBonusPartsFor(ctx, {
          ...filters,
          ...(label === 'cursor' && cursor ? { cursor } : {}),
        });
        if (label === 'default') {
          expect(items.length).toBeGreaterThan(0);
          expect(nextCursor).not.toBeNull();
          cursor = nextCursor ?? undefined;
        }
        expect(statements, label).toHaveLength(2);
        for (const { query, params } of statements) {
          const [row] = await client.unsafe(
            `explain (analyze, format json) ${query}`,
            params as ParameterOrJSON<never>[],
          );
          const [plan] = row!['QUERY PLAN'] as { 'Execution Time': number }[];
          expect(plan!['Execution Time'], label).toBeLessThan(BUDGET_MS);
        }
      }
    },
    60_000,
  );
});
