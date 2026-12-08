import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import { pgErrorInfo } from '../db/errors';
import { application, candidate, vacancy } from '../db/schema';

const applicationColumns = {
  id: application.id,
  candidateId: application.candidateId,
  vacancyId: application.vacancyId,
  verticalId: application.verticalId,
  positionId: application.positionId,
  stage: application.stage,
  ownerId: application.ownerId,
  sourcerId: application.sourcerId,
  sourceType: application.sourceType,
  version: application.version,
  stageEnteredAt: application.stageEnteredAt,
  createdAt: application.createdAt,
};

export class ActiveApplicationInGroupError extends Error {
  constructor() {
    super('ACTIVE_APPLICATION_IN_GROUP');
  }
}

export async function findCandidateParties(
  db: DbExecutor,
  candidateId: string,
) {
  const [row] = await db
    .select({ sourcerId: candidate.sourcerId, ownerId: candidate.ownerId })
    .from(candidate)
    .where(eq(candidate.id, candidateId))
    .limit(1);
  return row ?? null;
}

export async function lockReadableCandidate(
  db: DbExecutor,
  scope: SQL,
  candidateId: string,
) {
  const [row] = await db
    .select({
      id: candidate.id,
      verticalId: candidate.verticalId,
      sourcerId: candidate.sourcerId,
      ownerId: candidate.ownerId,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scope))
    .for('no key update')
    .limit(1);
  return row ?? null;
}

export async function lockReadableVacancy(
  db: DbExecutor,
  scope: SQL,
  vacancyId: string,
) {
  const [row] = await db
    .select({
      id: vacancy.id,
      verticalId: vacancy.verticalId,
      positionId: vacancy.positionId,
      teamLeadId: vacancy.teamLeadId,
      status: vacancy.status,
      createdBy: vacancy.createdBy,
      recruiterInitiated: vacancy.recruiterInitiated,
      openedAt: vacancy.openedAt,
    })
    .from(vacancy)
    .where(and(eq(vacancy.id, vacancyId), isNull(vacancy.deletedAt), scope))
    .for('share')
    .limit(1);
  return row ?? null;
}

export async function findActiveInGroup(
  db: DbExecutor,
  candidateId: string,
  positionId: string,
) {
  const [row] = await db
    .select({ vacancyId: application.vacancyId })
    .from(application)
    .where(
      and(
        eq(application.candidateId, candidateId),
        eq(application.positionId, positionId),
        isNull(application.deletedAt),
        inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertApplication(
  db: DbExecutor,
  values: typeof application.$inferInsert,
) {
  try {
    const [row] = await db
      .insert(application)
      .values(values)
      .returning(applicationColumns);
    return row!;
  } catch (error) {
    const info = pgErrorInfo(error);
    if (
      info?.sqlState === '23505' &&
      info.constraint === 'application_active_in_group_uq'
    )
      throw new ActiveApplicationInGroupError();
    throw error;
  }
}

export async function findApplicationCreatedBy(
  db: DbExecutor,
  applicationId: string,
  userId: string,
) {
  const [row] = await db
    .select(applicationColumns)
    .from(application)
    .where(
      and(
        eq(application.id, applicationId),
        eq(application.createdBy, userId),
        isNull(application.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function touchCandidateActivity(
  db: DbExecutor,
  candidateId: string,
  at: Date,
) {
  await db
    .update(candidate)
    .set({
      lastActivityAt: sql`greatest(${candidate.lastActivityAt}, ${at.toISOString()}::timestamptz)`,
    })
    .where(eq(candidate.id, candidateId));
}
