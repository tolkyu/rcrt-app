import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import {
  appSetting,
  appUser,
  application,
  candidate,
  entityEvent,
  entityEventPii,
  vacancy,
  vertical,
} from '../db/schema';
import { SCREENING_DATA_EVENT_TYPES } from '../events';
import type { RoutingGroupKey } from './routing-group';

const inGroup = (group: RoutingGroupKey) =>
  and(
    eq(vacancy.positionId, group.positionId),
    eq(vacancy.verticalId, group.verticalId),
    isNull(vacancy.deletedAt),
  );

export async function listGroupTeamLeadIds(
  db: DbExecutor,
  group: RoutingGroupKey,
) {
  const rows = await db
    .select({ teamLeadId: vacancy.teamLeadId })
    .from(vacancy)
    .where(inGroup(group));
  return rows.flatMap(({ teamLeadId }) => teamLeadId ?? []);
}

export async function lockRoutingVacancies(
  db: DbExecutor,
  sourceVacancyId: string | null,
  group: RoutingGroupKey | null,
  targetVacancyId?: string,
) {
  return db
    .select({ id: vacancy.id, teamLeadId: vacancy.teamLeadId })
    .from(vacancy)
    .where(
      or(
        inArray(
          vacancy.id,
          [sourceVacancyId, targetVacancyId].filter((id) => id != null),
        ),
        group ? inGroup(group) : undefined,
      ),
    )
    .orderBy(asc(vacancy.id))
    .for('share');
}

function routingCandidate(db: DbExecutor, candidateId: string) {
  return db
    .select({
      verticalId: candidate.verticalId,
      deletedAt: candidate.deletedAt,
      mergedIntoId: candidate.mergedIntoId,
      sourcerId: candidate.sourcerId,
      ownerId: candidate.ownerId,
    })
    .from(candidate)
    .where(eq(candidate.id, candidateId));
}

export async function findRoutingCandidate(
  db: DbExecutor,
  candidateId: string,
) {
  const [row] = await routingCandidate(db, candidateId);
  return row ?? null;
}

export async function lockRoutingCandidate(
  db: DbExecutor,
  candidateId: string,
) {
  const [row] = await routingCandidate(db, candidateId).for('no key update');
  return row ?? null;
}

export const groupTakenSql = sql<boolean>`exists (select 1 from ${application} ag where ag.candidate_id = ${application}.candidate_id and ag.position_id = ${application}.position_id and ag.id <> ${application}.id and ag.deleted_at is null and (${inArray(sql`ag.stage`, [...ACTIVE_APPLICATION_STAGES])} or (ag.created_at, ag.id) > (${application}.created_at, ${application}.id)))`;

export async function isGroupTaken(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({ taken: groupTakenSql })
    .from(application)
    .where(eq(application.id, applicationId));
  return row?.taken ?? true;
}

export async function listVacancyLabels(
  db: DbExecutor,
  vacancyIds: readonly string[],
) {
  if (vacancyIds.length === 0) return [];
  return db
    .select({
      id: vacancy.id,
      publicNo: vacancy.publicNo,
      title: vacancy.title,
      teamLeadName: appUser.fullName,
    })
    .from(vacancy)
    .leftJoin(appUser, eq(appUser.id, vacancy.teamLeadId))
    .where(inArray(vacancy.id, [...vacancyIds]));
}

export async function findRoutingSettings(db: DbExecutor, verticalId: string) {
  const [row] = await db
    .select({
      autoRouting: vertical.autoRoutingEnabled,
      cooldownDays: appSetting.routingRejectionCooldownDays,
    })
    .from(vertical)
    .innerJoin(appSetting, eq(appSetting.id, 1))
    .where(eq(vertical.id, verticalId));
  return row!;
}

export async function findScreeningData(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({ data: entityEventPii.data })
    .from(entityEvent)
    .innerJoin(entityEventPii, eq(entityEventPii.eventId, entityEvent.id))
    .where(
      and(
        eq(entityEvent.applicationId, applicationId),
        inArray(entityEvent.type, [...SCREENING_DATA_EVENT_TYPES]),
      ),
    )
    .orderBy(desc(entityEvent.occurredAt), desc(entityEvent.id))
    .limit(1);
  return row?.data ?? null;
}
