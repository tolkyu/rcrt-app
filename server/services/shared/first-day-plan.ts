import {
  probationPlan,
  type ProbationCommand,
  type ProbationWrite,
} from '../../domain/probation/plan';
import { probationError } from '../../http/probation-errors';
import { lockAcceptedOffer, lockProbation } from '../../repositories/probation';
import type { ApplicationRecordStep } from './application-record-write';

export async function plannedFirstDayWrite<
  T extends 'confirmFirstDay' | 'noShow',
>(
  step: ApplicationRecordStep,
  command: Extract<ProbationCommand, { type: T }>,
): Promise<Extract<ProbationWrite, { type: T }>> {
  const offer = await lockAcceptedOffer(step.tx, step.locked.id);
  const current = await lockProbation(step.tx, step.locked.id);
  const { answeredOn, confirmedStartDate } = offer ?? {};
  const planned = probationPlan(
    current,
    command,
    {
      stage: step.locked.stage,
      vacancyStatus: step.vacancy.status,
      vacancyDeleted: step.vacancy.deleted,
      acceptedOffer:
        offer && answeredOn && confirmedStartDate
          ? { ...offer, answeredOn, confirmedStartDate }
          : null,
      activeInGroup: false,
    },
    new Set(step.authors.auth.grants.keys()),
    step.at.clock,
  );
  if (!planned.ok) throw probationError(planned.code);
  return planned.write as Extract<ProbationWrite, { type: T }>;
}
