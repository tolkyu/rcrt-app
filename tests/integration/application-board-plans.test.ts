import { mkdirSync, writeFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import { boardQuerySchema } from '../../lib/schemas/application-board';
import {
  applicationReadWhere,
  applicationWriteWhere,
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
    }, 300000);
    afterAll(async () => {
      await db?.drop();
    });
    it.each(['HEAD_RECRUITER', 'RECRUITER', 'TEAM_LEAD'] as const)(
      '%s: uses a board index and no application sequential scan',
      async (role) => {
        const ctx = candidateContextFactory(() => db.runtime)('admin@demo', {
          as: perfUserId(0, role),
          roles: [{ role, verticalId: perfVerticalId(0) }],
        });
        const statement = boardStatement({
          filters: boardQuerySchema.parse({ verticalId: perfVerticalId(0) }),
          stages: ACTIVE_APPLICATION_STAGES,
          read: applicationReadWhere(ctx.auth),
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
        writeFileSync(`${reportDir}/${size}-${role}.json`, encoded);
        const parsed = z
          .array(
            z.object({
              'QUERY PLAN': z.array(z.object({ 'Execution Time': z.number() })),
            }),
          )
          .parse(plan);
        const elapsed = parsed[0]?.['QUERY PLAN'][0]?.['Execution Time'];
        console.log(`BOARD ${size} ${role}: ${elapsed} ms`);
        expect(Number.isFinite(elapsed)).toBe(true);
        expect(encoded).not.toMatch(
          /"Node Type": "Seq Scan",[^{}]*"Relation Name": "application"/u,
        );
        for (const index of expectedIndexes[role])
          expect(encoded).toContain(`"Index Name": "${index}"`);
      },
      120000,
    );
  });
}
