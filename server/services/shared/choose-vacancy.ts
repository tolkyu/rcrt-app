import { formatVacancyNumber } from '../../../lib/schemas/vacancy';
import type { Clock } from '../../domain/clock';
import { nextVacancy } from '../../domain/routing/rank';
import type { DbExecutor } from '../../db';
import { ConflictError } from '../../http/errors';
import { findVacancyChoice } from '../../repositories/routing-submit';
import { loadRouting } from '../application-routing';

export async function chooseVacancy(
  db: DbExecutor,
  clock: Clock,
  source: Parameters<typeof loadRouting>[1],
  lockedVacancyIds?: readonly string[],
) {
  const { input } = await loadRouting(db, source, lockedVacancyIds);
  const next = nextVacancy(input, clock);
  const choice = next ? await findVacancyChoice(db, next.id) : null;
  if (next && !choice) throw new ConflictError('STALE_STATE');
  return { choice, history: input };
}

export const choiceView = (
  choice: NonNullable<Awaited<ReturnType<typeof chooseVacancy>>['choice']>,
) => ({
  vacancyId: choice.id,
  number: formatVacancyNumber(choice.publicNo),
  title: choice.title,
  teamLeadName: choice.teamLeadName,
});
