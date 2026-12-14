import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import { appUser, application, candidate, vacancy } from '../db/schema';

const vacancyColumns = {
  id: vacancy.id,
  verticalId: vacancy.verticalId,
  status: vacancy.status,
  version: vacancy.version,
  createdBy: vacancy.createdBy,
  teamLeadId: vacancy.teamLeadId,
  recruiterInitiated: vacancy.recruiterInitiated,
  openedAt: vacancy.openedAt,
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

const activeInVacancy = (vacancyId: string) =>
  and(
    liveInVacancy(vacancyId),
    inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
  )!;

export async function hasApplicationPastNew(db: DbExecutor, vacancyId: string) {
  const [row] = await db
    .select({ id: application.id })
    .from(application)
    .where(
      and(
        liveInVacancy(vacancyId),
        or(
          gt(application.maxStageReached, 1),
          and(
            inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
            ne(application.stage, 'NEW'),
          ),
        ),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function listActiveCandidateIds(
  db: DbExecutor,
  vacancyId: string,
) {
  const rows = await db
    .selectDistinct({ candidateId: application.candidateId })
    .from(application)
    .where(activeInVacancy(vacancyId));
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

export async function lockActiveApplications(
  db: DbExecutor,
  vacancyId: string,
  access: DeleteAccess,
) {
  return db
    .select({
      id: application.id,
      candidateId: application.candidateId,
      stage: application.stage,
      version: application.version,
      visible: sql<boolean>`coalesce(${access.read}, false) and exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${access.candidateRead})`,
      decidable: sql<boolean>`coalesce(${access.write}, false)`,
    })
    .from(application)
    .where(activeInVacancy(vacancyId))
    .orderBy(asc(application.id))
    .for('update');
}

export async function listDeletePreview(
  db: DbExecutor,
  vacancyId: string,
  access: DeleteAccess,
) {
  return db
    .select({
      id: application.id,
      version: application.version,
      candidateId: candidate.id,
      candidateName: sql<string>`coalesce(${candidate.fullName}, '')`,
      ownerId: appUser.id,
      ownerName: appUser.fullName,
      decidable: sql<boolean>`coalesce(${access.write}, false)`,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(appUser, eq(appUser.id, application.ownerId))
    .where(
      and(
        liveInVacancy(vacancyId),
        eq(application.stage, 'NEW'),
        access.read,
        access.candidateRead,
      ),
    )
    .orderBy(
      sql`${candidate.fullName} collate "uk-UA-x-icu"`,
      asc(application.id),
    );
}
