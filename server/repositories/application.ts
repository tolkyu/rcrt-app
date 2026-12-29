import { and, asc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import { POLYGRAPH_FAILED_REASON } from '../../lib/polygraph-options';
import { TL_INTERVIEW_REASON_CODES } from '../../lib/schemas/interview';
import type { DbExecutor } from '../db';
import { pgErrorInfo } from '../db/errors';
import { application, candidate, rejectionReason, vacancy } from '../db/schema';

export const applicationColumns = {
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
    .where(and(eq(candidate.id, candidateId), isNull(candidate.deletedAt)))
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

export async function findReadableCandidateVertical(
  db: DbExecutor,
  scope: SQL,
  candidateId: string,
) {
  const [row] = await db
    .select({ verticalId: candidate.verticalId })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scope))
    .limit(1);
  return row?.verticalId ?? null;
}

export const addTargetColumns = {
  id: vacancy.id,
  verticalId: vacancy.verticalId,
  positionId: vacancy.positionId,
  teamLeadId: vacancy.teamLeadId,
  status: vacancy.status,
  createdBy: vacancy.createdBy,
  recruiterInitiated: vacancy.recruiterInitiated,
  openedAt: vacancy.openedAt,
};
export type AddTarget = NonNullable<Awaited<ReturnType<typeof findAddTarget>>>;

export async function findAddTarget(
  db: DbExecutor,
  scope: SQL,
  vacancyId: string,
) {
  const [row] = await db
    .select(addTargetColumns)
    .from(vacancy)
    .where(and(eq(vacancy.id, vacancyId), isNull(vacancy.deletedAt), scope))
    .limit(1);
  return row ?? null;
}

export async function lockReadableVacancy(
  db: DbExecutor,
  scope: SQL,
  vacancyId: string,
) {
  const [row] = await db
    .select(addTargetColumns)
    .from(vacancy)
    .where(and(eq(vacancy.id, vacancyId), isNull(vacancy.deletedAt), scope))
    .for('share')
    .limit(1);
  return row ?? null;
}

export async function lockVacancyForTransition(
  db: DbExecutor,
  vacancyId: string,
  strength: 'share' | 'no key update' = 'share',
) {
  const [row] = await db
    .select({
      status: vacancy.status,
      teamLeadId: vacancy.teamLeadId,
      deleted: sql<boolean>`${vacancy.deletedAt} is not null`,
    })
    .from(vacancy)
    .where(eq(vacancy.id, vacancyId))
    .for(strength)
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

const asGroupConflict = (error: unknown) => {
  const info = pgErrorInfo(error);
  return info?.sqlState === '23505' &&
    info.constraint === 'application_active_in_group_uq'
    ? new ActiveApplicationInGroupError()
    : error;
};

export async function moveApplicationRows(
  db: DbExecutor,
  move: {
    readonly ids: readonly string[];
    readonly vacancyId: string;
    readonly teamLeadId: string | null;
    readonly now: Date;
    readonly bonus: Required<
      Pick<
        typeof application.$inferInsert,
        'bonusAmountMinor' | 'bonusScheme' | 'bonusFixedAt'
      >
    > | null;
  },
) {
  try {
    return await db
      .update(application)
      .set({
        ...move.bonus,
        vacancyId: move.vacancyId,
        teamLeadId: move.teamLeadId,
        lastActivityAt: move.now,
        updatedAt: move.now,
        version: sql`${application.version} + 1`,
      })
      .where(
        and(
          inArray(application.id, [...move.ids]),
          isNull(application.deletedAt),
        ),
      )
      .returning(applicationColumns);
  } catch (error) {
    throw asGroupConflict(error);
  }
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
    throw asGroupConflict(error);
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
  candidateId: string | readonly string[],
  at: Date,
) {
  await db
    .update(candidate)
    .set({
      lastActivityAt: sql`greatest(${candidate.lastActivityAt}, ${at.toISOString()}::timestamptz)`,
    })
    .where(
      inArray(
        candidate.id,
        typeof candidateId === 'string' ? [candidateId] : [...candidateId],
      ),
    );
}

export async function lockCandidateRow(db: DbExecutor, candidateId: string) {
  const [row] = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(eq(candidate.id, candidateId))
    .for('no key update')
    .limit(1);
  return row ?? null;
}

const notReservedForReview = ne(rejectionReason.code, POLYGRAPH_FAILED_REASON);

export async function findOfferedRejectionReason(
  db: DbExecutor,
  code: string,
  options: { readonly afterPolygraphReview?: boolean } = {},
) {
  const [row] = await db
    .select({
      isActive: rejectionReason.isActive,
      requiresComment: rejectionReason.requiresComment,
    })
    .from(rejectionReason)
    .where(
      and(
        eq(rejectionReason.code, code),
        eq(rejectionReason.offeredInForm, true),
        options.afterPolygraphReview ? undefined : notReservedForReview,
      ),
    )
    .limit(1);
  return row ?? null;
}

const OFFERED = {
  RECRUITER: eq(rejectionReason.offeredInForm, true),
  HR: eq(rejectionReason.offeredInForm, true),
  TEAM_LEAD: eq(rejectionReason.offeredToTeamLead, true),
  TL_INTERVIEW: inArray(rejectionReason.code, [...TL_INTERVIEW_REASON_CODES]),
  PROBATION_FAIL: eq(rejectionReason.offeredInProbation, true),
} as const;

export function listOfferedRejectionReasons(
  db: DbExecutor,
  audience: keyof typeof OFFERED = 'RECRUITER',
) {
  return db
    .select({
      code: rejectionReason.code,
      label: rejectionReason.labelUk,
      requiresComment: rejectionReason.requiresComment,
    })
    .from(rejectionReason)
    .where(
      and(
        OFFERED[audience],
        eq(rejectionReason.isActive, true),
        notReservedForReview,
      ),
    )
    .orderBy(asc(rejectionReason.sortOrder), asc(rejectionReason.code));
}

export async function closeApplicationRow(
  db: DbExecutor,
  close: {
    readonly id: string;
    readonly expectedVersion: number;
    readonly fromStage: 'NEW' | 'IN_WORK';
    readonly stage: 'REJECTED' | 'WITHDRAWN';
    readonly reasonCode: string | null;
    readonly closedBy: string;
    readonly now: Date;
  },
) {
  const [row] = await db
    .update(application)
    .set({
      stage: close.stage,
      closedReasonCode: close.reasonCode,
      closedFromStage: close.fromStage,
      closedAt: close.now,
      closedBy: close.closedBy,
      stageEnteredAt: close.now,
      lastActivityAt: close.now,
      updatedAt: close.now,
      version: sql`${application.version} + 1`,
    })
    .where(
      and(
        eq(application.id, close.id),
        eq(application.version, close.expectedVersion),
        eq(application.stage, close.fromStage),
        isNull(application.deletedAt),
      ),
    )
    .returning(applicationColumns);
  return row ?? null;
}

export async function findReadableApplication(
  db: DbExecutor,
  scope: SQL,
  applicationId: string,
) {
  const [row] = await db
    .select(applicationColumns)
    .from(application)
    .where(and(eq(application.id, applicationId), scope))
    .limit(1);
  return row ?? null;
}

export async function listApplicationParties(
  db: DbExecutor,
  scope: SQL,
  applicationIds: readonly string[],
) {
  return db
    .select({ id: application.id, candidateId: application.candidateId })
    .from(application)
    .where(and(inArray(application.id, [...applicationIds]), scope));
}

export async function lockCandidateRows(
  db: DbExecutor,
  candidateIds: readonly string[],
) {
  await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(inArray(candidate.id, [...candidateIds]))
    .orderBy(asc(candidate.id))
    .for('no key update');
}

export async function lockApplicationsForReassign(
  db: DbExecutor,
  scope: SQL,
  applicationIds: readonly string[],
) {
  return db
    .select({
      ...applicationColumns,
      maxStageReached: application.maxStageReached,
      teamLeadId: application.teamLeadId,
    })
    .from(application)
    .where(and(inArray(application.id, [...applicationIds]), scope))
    .orderBy(asc(application.id))
    .for('update');
}

export async function setApplicationOwner(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly expectedVersion: number;
    readonly ownerId: string;
    readonly now: Date;
  },
) {
  const [row] = await db
    .update(application)
    .set({
      ownerId: change.ownerId,
      updatedAt: change.now,
      version: sql`${application.version} + 1`,
    })
    .where(
      and(
        eq(application.id, change.id),
        eq(application.version, change.expectedVersion),
        isNull(application.deletedAt),
      ),
    )
    .returning({ version: application.version });
  return row ?? null;
}
