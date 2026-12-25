import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import { appUser, application, vacancy } from '../db/schema';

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
