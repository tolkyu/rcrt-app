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
import { holdsEligibleTeamLeadSql } from './team-lead-eligibility';

export async function findVacancyTeamLeadId(
  db: DbExecutor,
  applicationId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ teamLeadId: vacancy.teamLeadId })
    .from(application)
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .where(eq(application.id, applicationId));
  return row?.teamLeadId ?? null;
}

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
      createdAt: application.createdAt,
      application: {
        verticalId: application.verticalId,
        ownerId: application.ownerId,
        sourcerId: application.sourcerId,
        teamLeadId: application.teamLeadId,
        stage: application.stage,
        maxStageReached: application.maxStageReached,
      },
      vacancyStatus: vacancy.status,
      vacancyTeamLeadId: sql<
        string | null
      >`case when ${holdsEligibleTeamLeadSql(sql`${vacancy.teamLeadId}`, sql`${vacancy.verticalId}`)} then ${vacancy.teamLeadId} end`,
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

export async function lockProbation(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({
      id: probation.id,
      startDate: probation.startDate,
      days: probation.probationDays,
      plannedEndDate: probation.plannedEndDate,
      status: probation.status,
      actualEndDate: probation.actualEndDate,
      closedAt: probation.closedAt,
    })
    .from(probation)
    .where(eq(probation.applicationId, applicationId))
    .for('update');
  return row ?? null;
}

export async function lockAcceptedOffer(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({
      id: offer.id,
      versionNo: offer.versionNo,
      days: offer.probationDays,
      answeredOn: offer.answeredOn,
      confirmedStartDate: offer.confirmedStartDate,
    })
    .from(offer)
    .where(
      and(eq(offer.applicationId, applicationId), eq(offer.status, 'ACCEPTED')),
    )
    .for('update');
  return row ?? null;
}

export async function closeActiveProbation(
  db: DbExecutor,
  close: {
    readonly id: string;
    readonly status: 'PASSED' | 'FAILED';
    readonly actualEndDate: string;
    readonly passedByOverride: boolean;
    readonly failReasonCode: string | null;
    readonly closedAt: Date;
    readonly closedBy: string;
  },
): Promise<boolean> {
  const { id, ...columns } = close;
  const rows = await db
    .update(probation)
    .set({ ...columns, updatedAt: close.closedAt })
    .where(and(eq(probation.id, id), eq(probation.status, 'ACTIVE')))
    .returning({ id: probation.id });
  return rows.length === 1;
}

export async function correctProbationStart(
  db: DbExecutor,
  correction: {
    readonly id: string;
    readonly startDate: string;
    readonly plannedEndDate: string;
    readonly now: Date;
  },
): Promise<boolean> {
  const { id, startDate, plannedEndDate, now } = correction;
  const rows = await db
    .update(probation)
    .set({ startDate, plannedEndDate, updatedAt: now })
    .where(and(eq(probation.id, id), eq(probation.status, 'ACTIVE')))
    .returning({ id: probation.id });
  return rows.length === 1;
}

export async function reopenProbation(
  db: DbExecutor,
  reopen: {
    readonly id: string;
    readonly from: 'PASSED' | 'FAILED';
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await db
    .update(probation)
    .set({
      status: 'ACTIVE',
      actualEndDate: null,
      passedByOverride: false,
      failReasonCode: null,
      closedAt: null,
      closedBy: null,
      updatedAt: reopen.now,
    })
    .where(and(eq(probation.id, reopen.id), eq(probation.status, reopen.from)))
    .returning({ id: probation.id });
  return rows.length === 1;
}

export async function isApplicationInWriteScope(
  db: DbExecutor,
  applicationId: string,
  writeScope: SQL,
): Promise<boolean> {
  const rows = await db
    .select({ id: application.id })
    .from(application)
    .where(and(eq(application.id, applicationId), writeScope));
  return rows.length === 1;
}
