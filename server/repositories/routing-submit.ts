import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import { appSetting, appUser, application, vacancy } from '../db/schema';

const inGroup = (positionId: string) =>
  and(eq(vacancy.positionId, positionId), isNull(vacancy.deletedAt));

export function listGroupTeamLeads(
  db: Pick<DbExecutor, 'select'>,
  positionId: string,
) {
  return db
    .select({ id: vacancy.id, teamLeadId: vacancy.teamLeadId })
    .from(vacancy)
    .where(inGroup(positionId));
}

export function lockGroupVacancies(
  db: Pick<DbExecutor, 'select'>,
  positionId: string,
) {
  return db
    .select({ id: vacancy.id, teamLeadId: vacancy.teamLeadId })
    .from(vacancy)
    .where(inGroup(positionId))
    .orderBy(asc(vacancy.id))
    .for('share');
}

export async function findVacancyChoice(
  db: Pick<DbExecutor, 'select'>,
  vacancyId: string,
) {
  const [row] = await db
    .select({
      id: vacancy.id,
      publicNo: vacancy.publicNo,
      title: vacancy.title,
      verticalId: vacancy.verticalId,
      positionId: vacancy.positionId,
      teamLeadId: vacancy.teamLeadId,
      teamLeadName: appUser.fullName,
    })
    .from(vacancy)
    .innerJoin(appUser, eq(appUser.id, vacancy.teamLeadId))
    .where(eq(vacancy.id, vacancyId))
    .limit(1);
  return row ?? null;
}

export async function findCooldownDays(db: Pick<DbExecutor, 'select'>) {
  const [row] = await db
    .select({ days: appSetting.routingRejectionCooldownDays })
    .from(appSetting)
    .limit(1);
  if (!row) throw new Error('APP_SETTING_MISSING');
  return row.days;
}

export async function hasActiveElsewhere(
  db: Pick<DbExecutor, 'select'>,
  candidateId: string,
  positionId: string | null,
) {
  const rows = await db
    .select({ id: application.id })
    .from(application)
    .where(
      and(
        eq(application.candidateId, candidateId),
        isNull(application.deletedAt),
        inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
        positionId === null
          ? undefined
          : or(
              isNull(application.positionId),
              ne(application.positionId, positionId),
            ),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
