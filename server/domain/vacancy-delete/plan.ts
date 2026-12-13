import type { VacancyDeleteDecision } from '../../../lib/schemas/vacancy-delete';
import type { Stage } from '../../authz/types';

export const VACANCY_DELETED_REASON = 'VACANCY_DELETED';

export interface LockedApplication {
  readonly id: string;
  readonly version: number;
  readonly stage: Stage;
  readonly decidable: boolean;
}

export interface SubmittedDecision {
  readonly applicationId: string;
  readonly expectedVersion: number;
  readonly decision: VacancyDeleteDecision;
}

export interface PlannedClose {
  readonly applicationId: string;
  readonly storedVersion: number;
  readonly expectedVersion: number;
  readonly reasonCode: string;
  readonly comment: string | undefined;
}

export type DeletePlan =
  | { readonly refusal: 'VACANCY_HAS_ACTIVE_APPLICATIONS' | 'STALE_STATE' }
  | { readonly refusal: null; readonly closes: readonly PlannedClose[] };

export function planVacancyDelete(
  applications: readonly LockedApplication[],
  submitted: readonly SubmittedDecision[],
): DeletePlan {
  if (applications.some(({ stage }) => stage !== 'NEW'))
    return { refusal: 'VACANCY_HAS_ACTIVE_APPLICATIONS' };
  const decidable = applications.filter(({ decidable: flag }) => flag);
  const byId = new Map(submitted.map((item) => [item.applicationId, item]));
  if (
    byId.size !== submitted.length ||
    byId.size !== decidable.length ||
    decidable.some(({ id }) => !byId.has(id))
  )
    return { refusal: 'STALE_STATE' };
  const closes: PlannedClose[] = [];
  for (const application of applications) {
    const choice = byId.get(application.id);
    if (!choice) {
      closes.push({
        applicationId: application.id,
        storedVersion: application.version,
        expectedVersion: application.version,
        reasonCode: VACANCY_DELETED_REASON,
        comment: undefined,
      });
      continue;
    }
    if (choice.expectedVersion !== application.version)
      return { refusal: 'STALE_STATE' };
    closes.push({
      applicationId: application.id,
      storedVersion: application.version,
      expectedVersion: choice.expectedVersion,
      ...(choice.decision.action === 'POOL'
        ? { reasonCode: VACANCY_DELETED_REASON, comment: undefined }
        : {
            reasonCode: choice.decision.reasonCode,
            comment: choice.decision.comment,
          }),
    });
  }
  return { refusal: null, closes };
}
