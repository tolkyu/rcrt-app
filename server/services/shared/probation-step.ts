import {
  probationPlan,
  type ProbationCase,
  type ProbationCommand,
  type ProbationWrite,
} from '../../domain/probation/plan';
import type { ProbationFacts } from '../../domain/probation/period';
import { probationError } from '../../http/probation-errors';
import type { ApplicationRecordStep } from './application-record-write';

interface OfferAnswer {
  readonly id: string;
  readonly versionNo: number;
  readonly days: number;
  readonly answeredOn: string | null;
  readonly confirmedStartDate: string | null;
}

export function acceptedOfferOf(
  offer: OfferAnswer | null,
): ProbationCase['acceptedOffer'] {
  if (!offer?.answeredOn || !offer.confirmedStartDate) return null;
  const { id, versionNo, days, answeredOn, confirmedStartDate } = offer;
  return { id, versionNo, days, answeredOn, confirmedStartDate };
}

export function plannedProbationWrite<T extends ProbationCommand['type']>(
  step: ApplicationRecordStep,
  current: ProbationFacts | null,
  command: Extract<ProbationCommand, { type: T }>,
  facts: {
    readonly acceptedOffer?: ProbationCase['acceptedOffer'];
    readonly activeInGroup?: boolean;
    readonly grants?: Parameters<typeof probationPlan>[3];
  } = {},
): Extract<ProbationWrite, { type: T }> {
  const planned = probationPlan(
    current,
    command,
    {
      stage: step.locked.stage,
      vacancyStatus: step.vacancy.status,
      vacancyDeleted: step.vacancy.deleted,
      vacancyTeamLeadId: step.vacancy.teamLeadId,
      acceptedOffer: facts.acceptedOffer ?? null,
      activeInGroup: facts.activeInGroup ?? false,
      applicationCreatedAt: step.locked.createdAt,
    },
    facts.grants ?? new Set(step.authors.auth.grants.keys()),
    step.at.clock,
  );
  if (!planned.ok) throw probationError(planned.code);
  return planned.write as Extract<ProbationWrite, { type: T }>;
}
