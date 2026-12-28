import { mkdirSync, writeFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import { boardQuerySchema } from '../../lib/schemas/application-board';
import {
  applicationReadWhere,
  applicationWriteWhere,
  offerFileReadWhere,
  polygraphFileReadWhere,
} from '../../server/authz/candidate-scope';
import {
  PERF,
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import {
  boardStatement,
  BOARD_WRITE_PERMISSIONS,
} from '../../server/repositories/application-board';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

const originalSize = PERF.candidates;
const expectedIndexes = {
  HEAD_RECRUITER: ['application_board_vertical_idx'],
  RECRUITER: ['application_board_owner_idx', 'application_board_sourcer_idx'],
  TEAM_LEAD: ['application_board_team_lead_idx'],
} as const;
afterAll(() => {
  PERF.candidates = originalSize;
});
for (const size of [10000, 50000]) {
  describe(`board actual lateral query on ${size} perf candidates`, () => {
    let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
    beforeAll(async () => {
      db = await createTemporaryDatabase();
      PERF.candidates = size;
      await seedPerf(db.source);
      await db.admin`insert into app.offer (application_id, version_no, status,
          created_by, salary_amount_minor, salary_currency, gross_net,
          pay_period, start_date, probation_days, superseded_at,
          superseded_cause)
        select a.id, v.n, case when v.n = 1 then 'SUPERSEDED' else 'DRAFT' end,
          (select id from app.app_user order by id limit 1), 250000, 'USD',
          'NET', 'MONTH', '2026-12-01', 90,
          case when v.n = 1 then now() end,
          case when v.n = 1 then 'NEW_VERSION' end
        from (select id from app.application
          order by (stage = 'OFFER') desc, id limit 1500) a
        cross join (values (1), (2)) v(n)`;
      await db.admin`vacuum (analyze) app.offer`;
    }, 300000);
    afterAll(async () => {
      await db?.drop();
    });
    it.each([
      ['HEAD_RECRUITER', false],
      ['RECRUITER', false],
      ['TEAM_LEAD', false],
      ['HEAD_RECRUITER', true],
      ['RECRUITER', true],
    ] as const)(
      '%s (mine %s): uses a board index and no application sequential scan',
      async (role, mine) => {
        const ctx = candidateContextFactory(() => db.runtime)('admin@demo', {
          as: perfUserId(0, role),
          roles: [{ role, verticalId: perfVerticalId(0) }],
        });
        const statement = boardStatement({
          filters: boardQuerySchema.parse({
            verticalId: perfVerticalId(0),
            mine: String(mine),
          }),
          stages: ACTIVE_APPLICATION_STAGES,
          read: applicationReadWhere(ctx.auth),
          polygraphFileRead: polygraphFileReadWhere(ctx.auth),
          offerFileRead: offerFileReadWhere(ctx.auth),
          writes: new Map(
            BOARD_WRITE_PERMISSIONS.map((permission) => [
              permission,
              applicationWriteWhere(ctx.auth, permission),
            ]),
          ),
          userId: ctx.auth.userId,
          ownArms: role === 'RECRUITER',
          cursor: null,
        });
        const plan = await ctx.db.execute(
          sql`explain (analyze, buffers, format json) ${statement}`,
        );
        const encoded = JSON.stringify(plan, null, 2);
        const reportDir = `.cache/p3-s9-board-read/${process.env.S9_PLAN_RUN ?? 'latest'}`;
        mkdirSync(reportDir, { recursive: true });
        writeFileSync(
          `${reportDir}/${size}-${role}${mine ? '-mine' : ''}.json`,
          encoded,
        );
        const parsed = z
          .array(
            z.object({
              'QUERY PLAN': z.array(z.object({ 'Execution Time': z.number() })),
            }),
          )
          .parse(plan);
        const elapsed = parsed[0]?.['QUERY PLAN'][0]?.['Execution Time'];
        console.log(`BOARD ${size} ${role} mine=${mine}: ${elapsed} ms`);
        expect(Number.isFinite(elapsed)).toBe(true);
        expect(encoded).not.toMatch(
          /"Node Type": "Seq Scan",[^{}]*"Relation Name": "application"/u,
        );
        expect(encoded).not.toMatch(
          /"Node Type": "Seq Scan",[^{}]*"Relation Name": "offer"/u,
        );
        expect(encoded).not.toMatch(
          /"Node Type": "Seq Scan",[^{}]*"Relation Name": "probation"/u,
        );
        for (const index of [
          ...expectedIndexes[mine ? 'RECRUITER' : role],
          'interview_application_idx',
          'offer_application_version_uq',
          'probation_application_uq',
          'app_user_pkey',
        ])
          expect(encoded).toContain(`"Index Name": "${index}"`);
      },
      120000,
    );
  });
}
