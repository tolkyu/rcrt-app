import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { CandidateCursor } from '../../lib/schemas/candidate';
import type { DbExecutor } from '../db';
import { appUser, candidate } from '../db/schema';
import { inTalentPool } from './candidate';

const rowSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  currentTitle: z.string().nullable(),
  currentCompany: z.string().nullable(),
  lastActivityAt: z.coerce.date(),
  owner: z.object({
    id: z.uuid(),
    fullName: z.string(),
    isActive: z.boolean(),
  }),
});
export type VacancyPoolRow = z.infer<typeof rowSchema>;

export interface VacancyPoolInput {
  readonly verticalId: string;
  readonly readable: SQL;
  readonly poolVisible: SQL;
  readonly search: SQL | null;
  readonly cursor: CandidateCursor | null;
  readonly limit: number;
}

export async function listVacancyPoolCandidates(
  db: DbExecutor,
  input: VacancyPoolInput,
): Promise<VacancyPoolRow[]> {
  const { verticalId, readable, poolVisible, search, cursor, limit } = input;
  const rows = await db
    .select({
      id: candidate.id,
      fullName: candidate.fullName,
      currentTitle: candidate.currentTitle,
      currentCompany: candidate.currentCompany,
      lastActivityAt: candidate.lastActivityAt,
      owner: sql`jsonb_build_object('id', ${appUser.id}, 'fullName', ${appUser.fullName}, 'isActive', ${appUser.isActive})`,
    })
    .from(candidate)
    .innerJoin(appUser, eq(appUser.id, candidate.ownerId))
    .where(
      and(
        readable,
        poolVisible,
        inTalentPool,
        eq(candidate.verticalId, verticalId),
        search ?? undefined,
        cursor
          ? sql`(${candidate.lastActivityAt}, ${candidate.id}) < (${cursor.lastActivityAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(candidate.lastActivityAt), desc(candidate.id))
    .limit(limit);
  return z.array(rowSchema).parse(rows);
}
