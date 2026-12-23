import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import { appUser, application, candidate, vacancy } from '../db/schema';
import { addTargetColumns } from './application';

const vacancyColumns = {
  id: vacancy.id,
  verticalId: vacancy.verticalId,
  status: vacancy.status,
  version: vacancy.version,
  createdBy: vacancy.createdBy,
  teamLeadId: vacancy.teamLeadId,
  recruiterInitiated: vacancy.recruiterInitiated,
  openedAt: vacancy.openedAt,
  positionId: vacancy.positionId,
};

export async function findVacancyForDelete(
  db: DbExecutor,
  scope: SQL,
  vacancyId: string,
  lock: boolean,
) {
  const query = db
    .select(vacancyColumns)
    .from(vacancy)
    .where(and(eq(vacancy.id, vacancyId), isNull(vacancy.deletedAt), scope))
    .limit(1);
  const [row] = await (lock ? query.for('no key update') : query);
  return row ?? null;
}

export async function findVacancyDeleteReplay(
  db: DbExecutor,
  input: { readonly id: string; readonly actorId: string; readonly scope: SQL },
) {
  const [row] = await db
    .select(vacancyColumns)
    .from(vacancy)
    .where(
      and(
        eq(vacancy.id, input.id),
        isNotNull(vacancy.deletedAt),
        eq(vacancy.deletedBy, input.actorId),
        eq(vacancy.deleteReason, 'vacancy_deleted'),
        input.scope,
      ),
    )
    .limit(1);
  return row ?? null;
}

const liveInVacancy = (vacancyId: string) =>
  and(eq(application.vacancyId, vacancyId), isNull(application.deletedAt))!;

export async function findMaxStageRank(db: DbExecutor, vacancyId: string) {
  const [row] = await db
    .select({ rank: sql<number | null>`max(${application.maxStageReached})` })
    .from(application)
    .where(liveInVacancy(vacancyId));
  return row?.rank ?? null;
}

const pastInWork = or(
  gt(application.maxStageReached, 2),
  and(
    inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
    notInArray(application.stage, ['NEW', 'IN_WORK']),
  ),
)!;

export async function hasApplicationPastInWork(
  db: DbExecutor,
  vacancyId: string,
) {
  const [row] = await db
    .select({ id: application.id })
    .from(application)
    .where(and(liveInVacancy(vacancyId), pastInWork))
    .limit(1);
  return row !== undefined;
}

export async function listRetainedCandidateIds(
  db: DbExecutor,
  vacancyId: string,
) {
  const rows = await db
    .selectDistinct({ candidateId: application.candidateId })
    .from(application)
    .where(liveInVacancy(vacancyId));
  return rows.map(({ candidateId }) => candidateId).sort();
}

export async function lockCandidatesInOrder(
  db: DbExecutor,
  candidateIds: readonly string[],
) {
  if (candidateIds.length === 0) return [];
  const rows = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(inArray(candidate.id, [...candidateIds]))
    .orderBy(asc(candidate.id))
    .for('no key update');
  return rows.map(({ id }) => id);
}

export interface DeleteAccess {
  readonly read: SQL;
  readonly write: SQL;
  readonly candidateRead: SQL;
}

const retainedColumns = (access: DeleteAccess) => ({
  id: application.id,
  version: application.version,
  candidateId: application.candidateId,
  ownerId: application.ownerId,
  stage: application.stage,
  maxStageReached: application.maxStageReached,
  positionId: application.positionId,
  teamLeadId: application.teamLeadId,
  pastInWork: sql<boolean>`coalesce(${pastInWork}, false)`,
  visible: sql<boolean>`coalesce(${access.read}, false) and exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${access.candidateRead})`,
  decidable: sql<boolean>`coalesce(${access.write}, false)`,
});

export async function lockRetainedApplications(
  db: DbExecutor,
  vacancyId: string,
  access: DeleteAccess,
) {
  return db
    .select(retainedColumns(access))
    .from(application)
    .where(liveInVacancy(vacancyId))
    .orderBy(asc(application.id))
    .for('update');
}

export async function readDeleteSnapshot(
  db: DbExecutor,
  vacancyId: string,
  access: DeleteAccess,
) {
  return db
    .select({
      ...retainedColumns(access),
      candidateName: sql<string>`coalesce(${candidate.fullName}, '')`,
      ownerName: appUser.fullName,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(appUser, eq(appUser.id, application.ownerId))
    .where(liveInVacancy(vacancyId))
    .orderBy(
      sql`${candidate.fullName} collate "uk-UA-x-icu"`,
      asc(application.id),
    );
}

export async function listMoveTargets(
  db: DbExecutor,
  input: {
    readonly scope: SQL;
    readonly sourceId: string;
    readonly positionId: string;
    readonly verticalId: string;
  },
) {
  return db
    .select({
      ...addTargetColumns,
      number: vacancy.publicNo,
      title: vacancy.title,
      teamLeadName: appUser.fullName,
    })
    .from(vacancy)
    .leftJoin(appUser, eq(appUser.id, vacancy.teamLeadId))
    .where(
      and(
        eq(vacancy.positionId, input.positionId),
        eq(vacancy.verticalId, input.verticalId),
        isNull(vacancy.deletedAt),
        sql`${vacancy.status} = 'OPEN'`,
        ne(vacancy.id, input.sourceId),
        input.scope,
      ),
    )
    .orderBy(asc(vacancy.publicNo));
}

export async function lockMoveTarget(
  db: DbExecutor,
  scope: SQL,
  vacancyId: string,
) {
  const [row] = await db
    .select({ ...addTargetColumns, deletedAt: vacancy.deletedAt })
    .from(vacancy)
    .where(and(eq(vacancy.id, vacancyId), scope))
    .for('share');
  return row ?? null;
}
