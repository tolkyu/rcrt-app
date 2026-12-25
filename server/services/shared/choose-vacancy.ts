import { formatVacancyNumber } from '../../../lib/schemas/vacancy';
import type { Clock } from '../../domain/clock';
import { nextVacancy } from '../../domain/routing/rank';
import type { DbExecutor } from '../../db';
import { ConflictError } from '../../http/errors';
import { listRoutingGroup } from '../../repositories/routing-group';
import {
  findCooldownDays,
  findVacancyChoice,
} from '../../repositories/routing-submit';
import { listTlRejections } from '../../repositories/tl-rejection';

export async function chooseVacancy(
  db: DbExecutor,
  clock: Clock,
  request: {
    readonly group: { positionId: string; verticalId: string };
    readonly candidateId: string;
    readonly sourceVacancyId: string | null;
    readonly lockedIds?: ReadonlySet<string>;
  },
) {
  const { group, candidateId, lockedIds } = request;
  const [vacancies, rejections, cooldownDays] = await Promise.all([
    listRoutingGroup(db, group),
    listTlRejections(db, { candidateId, positionId: group.positionId }),
    findCooldownDays(db),
  ]);
  const next = nextVacancy(
    {
      vacancies: lockedIds
        ? vacancies.filter((row) => lockedIds.has(row.id))
        : vacancies,
      rejections,
      cooldownDays,
      sourceVacancyId: request.sourceVacancyId,
    },
    clock,
  );
  if (!next) return null;
  const choice = await findVacancyChoice(db, next.id);
  if (!choice) throw new ConflictError('STALE_STATE');
  return choice;
}

export const choiceView = (
  choice: NonNullable<Awaited<ReturnType<typeof chooseVacancy>>>,
) => ({
  vacancyId: choice.id,
  number: formatVacancyNumber(choice.publicNo),
  title: choice.title,
  teamLeadName: choice.teamLeadName,
});
