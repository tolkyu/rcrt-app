import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import { POLYGRAPH_FAILED_REASON } from '../../lib/polygraph-options';
import type { DbExecutor } from '../db';
import {
  application,
  candidate,
  polygraph,
  rejectionReason,
  vacancy,
} from '../db/schema';
import { CLONE_SUGGESTION_REASONS } from '../domain/vacancy-clone';

export const sourceOfClone = (cloneId: string): SQL =>
  sql`(select clone.cloned_from_vacancy_id from ${vacancy} as clone where clone.id = ${cloneId})`;

export async function findCloneSource(
  db: DbExecutor,
  readable: SQL,
  sourceId: string | SQL,
) {
  const [row] = await db
    .select({
      id: vacancy.id,
      publicNo: vacancy.publicNo,
      readable: sql<boolean>`coalesce((${readable}), false)`,
    })
    .from(vacancy)
    .where(and(isNull(vacancy.deletedAt), eq(vacancy.id, sourceId)))
    .limit(1);
  return row ?? null;
}

const rowSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  currentTitle: z.string().nullable(),
  formerEmployee: z.boolean(),
  reason: z.string(),
  rejectedOn: z.iso.date(),
});
export type CloneSuggestionRow = z.infer<typeof rowSchema>;

export interface CloneSuggestionPosition {
  readonly rejectedOn: string;
  readonly candidateId: string;
}

export interface CloneSuggestionInput {
  readonly sourceId: string;
  readonly cloneId: string;
  readonly verticalId: string;
  readonly readable: SQL;
  readonly applications: SQL;
  readonly poolVisible: SQL;
  readonly cursor: CloneSuggestionPosition | null;
  readonly limit: number;
}

const byName = (name: SQL) => sql`${name} collate "uk-UA-x-icu"`;

export async function listCloneSuggestionRows(
  db: DbExecutor,
  input: CloneSuggestionInput,
): Promise<CloneSuggestionRow[]> {
  const rejected = db
    .selectDistinctOn([application.candidateId], {
      candidateId: application.candidateId,
      reasonCode: application.closedReasonCode,
      rejectedOn:
        sql<string>`(${application.closedAt} at time zone 'Europe/Kyiv')::date`.as(
          'rejected_on',
        ),
    })
    .from(application)
    .where(
      and(
        eq(application.vacancyId, input.sourceId),
        input.applications,
        eq(application.stage, 'REJECTED'),
        inArray(application.closedReasonCode, [...CLONE_SUGGESTION_REASONS]),
      ),
    )
    .orderBy(
      application.candidateId,
      desc(application.closedAt),
      desc(application.id),
    )
    .as('rejected');
  const name = byName(sql`${candidate.fullName}`);
  const { cursor } = input;
  const unsuitable = sql`exists (select 1 from ${application} where ${application.candidateId} = ${candidate.id} and ${isNull(application.deletedAt)} and (${inArray(application.stage, [...ACTIVE_APPLICATION_STAGES, 'PROBATION_PASSED', 'PROBATION_FAILED'])} or ${eq(application.closedReasonCode, POLYGRAPH_FAILED_REASON)} or ${eq(application.vacancyId, input.cloneId)} or exists (select 1 from ${polygraph} where ${polygraph.applicationId} = ${application.id} and ${polygraph.status} = 'FAILED')))`;
  const rows = await db
    .select({
      id: candidate.id,
      fullName: candidate.fullName,
      currentTitle: candidate.currentTitle,
      formerEmployee: candidate.formerEmployee,
      reason: rejectionReason.labelUk,
      rejectedOn: sql<string>`to_char(${rejected.rejectedOn}, 'YYYY-MM-DD')`,
    })
    .from(rejected)
    .innerJoin(candidate, eq(candidate.id, rejected.candidateId))
    .innerJoin(rejectionReason, eq(rejectionReason.code, rejected.reasonCode))
    .where(
      and(
        input.readable,
        input.poolVisible,
        eq(candidate.verticalId, input.verticalId),
        sql`not ${unsuitable}`,
        cursor
          ? sql`(${rejected.rejectedOn} < ${cursor.rejectedOn}::date or (${rejected.rejectedOn} = ${cursor.rejectedOn}::date and (${name}, ${candidate.id}) > (select ${byName(sql`coalesce(seen.full_name, '')`)}, seen.id from ${candidate} as seen where seen.id = ${cursor.candidateId})))`
          : undefined,
      ),
    )
    .orderBy(desc(rejected.rejectedOn), name, candidate.id)
    .limit(input.limit);
  return z.array(rowSchema).parse(rows);
}
