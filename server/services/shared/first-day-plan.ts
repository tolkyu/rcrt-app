import type {
  ProbationCommand,
  ProbationWrite,
} from '../../domain/probation/plan';
import { lockAcceptedOffer, lockProbation } from '../../repositories/probation';
import type { ApplicationRecordStep } from './application-record-write';
import { acceptedOfferOf, plannedProbationWrite } from './probation-step';

export async function plannedFirstDayWrite<
  T extends 'confirmFirstDay' | 'noShow',
>(
  step: ApplicationRecordStep,
  command: Extract<ProbationCommand, { type: T }>,
): Promise<Extract<ProbationWrite, { type: T }>> {
  const offer = await lockAcceptedOffer(step.tx, step.locked.id);
  const current = await lockProbation(step.tx, step.locked.id);
  return plannedProbationWrite(step, current, command, {
    acceptedOffer: acceptedOfferOf(offer),
    grants: new Set(),
  });
}
