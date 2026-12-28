import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import {
  application,
  entityEvent,
  entityEventPii,
  offer,
  probation,
  rejectionReason,
  vacancy,
  vacancyStageCount,
} from '../db/schema';

export type NewProbation = Omit<
  typeof probation.$inferInsert,
  'plannedEndDate'
>;

export async function insertProbations(
  db: DbExecutor,
  rows: readonly NewProbation[],
): Promise<void> {
  if (!rows.length) return;
  await db.insert(probation).values(
    rows.map((row) => ({
      ...row,
      plannedEndDate: sql`${row.startDate}::date + ${row.probationDays - 1}::int`,
    })),
  );
}

const NO_SHOW_REASON = 'FIRST_DAY_NO_SHOW';

export async function findProbationCase(
  db: DbExecutor,
  applicationId: string,
  read: SQL,
) {
  const sibling = alias(application, 'group_application');
  const activeInGroup = db
    .select({ one: sql`1` })
    .from(sibling)
    .where(
      and(
        eq(sibling.candidateId, application.candidateId),
        eq(sibling.positionId, application.positionId),
        sql`${sibling.id} <> ${application.id}`,
        sql`${sibling.deletedAt} is null`,
        inArray(sibling.stage, [...ACTIVE_APPLICATION_STAGES]),
      ),
    );
  const reasonCode = sql`coalesce(${probation.failReasonCode}, case when ${application.closedReasonCode} = ${NO_SHOW_REASON} then ${application.closedReasonCode} end)`;
  const [row] = await db
    .select({
      applicationVersion: application.version,
      application: {
        verticalId: application.verticalId,
        ownerId: application.ownerId,
        sourcerId: application.sourcerId,
        teamLeadId: application.teamLeadId,
        stage: application.stage,
        maxStageReached: application.maxStageReached,
      },
      vacancyStatus: vacancy.status,
      placesTaken: sql<boolean>`(select coalesce(sum(c.count), 0) from ${vacancyStageCount} c where c.vacancy_id = ${vacancy.id} and c.stage in ('PROBATION', 'PROBATION_PASSED')) >= ${vacancy.headcount}`,
      activeInGroup: sql<boolean>`exists ${activeInGroup}`,
      offer: {
        id: offer.id,
        versionNo: offer.versionNo,
        days: offer.probationDays,
        answeredOn: offer.answeredOn,
        confirmedStartDate: offer.confirmedStartDate,
      },
      probation: {
        startDate: probation.startDate,
        days: probation.probationDays,
        plannedEndDate: probation.plannedEndDate,
        status: probation.status,
        actualEndDate: probation.actualEndDate,
        closedAt: probation.closedAt,
      },
      reason: {
        code: rejectionReason.code,
        label: rejectionReason.labelUk,
      },
      comment: sql<
        string | null
      >`(select p.data->>'comment' from ${entityEvent} e left join ${entityEventPii} p on p.event_id = e.id where e.application_id = ${application.id} and case when ${probation.id} is not null then e.type like 'probation.%' else ${application.closedReasonCode} = ${NO_SHOW_REASON} and e.type = 'application.stage_changed' and e.payload->>'via' = ${NO_SHOW_REASON} end order by e.occurred_at desc, e.id desc limit 1)`,
    })
    .from(application)
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .leftJoin(
      offer,
      and(
        eq(offer.applicationId, application.id),
        eq(offer.status, 'ACCEPTED'),
      ),
    )
    .leftJoin(probation, eq(probation.applicationId, application.id))
    .leftJoin(rejectionReason, eq(rejectionReason.code, reasonCode))
    .where(and(eq(application.id, applicationId), read));
  return row ?? null;
}
