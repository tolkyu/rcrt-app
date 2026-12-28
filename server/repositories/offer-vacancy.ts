import { eq } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { vacancy } from '../db/schema';

export async function findOfferVacancyDefaults(
  db: DbExecutor,
  vacancyId: string,
) {
  const [row] = await db
    .select({
      probationDays: vacancy.probationDays,
      minMinor: vacancy.salaryMinMinor,
      maxMinor: vacancy.salaryMaxMinor,
      currency: vacancy.salaryCurrency,
    })
    .from(vacancy)
    .where(eq(vacancy.id, vacancyId))
    .limit(1);
  return row!;
}
