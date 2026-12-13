import type { VacancyDeleteDecision } from '../../../lib/schemas/vacancy-delete';
import type { Stage } from '../../authz/types';

export const VACANCY_DELETED_REASON = 'VACANCY_DELETED';

export interface LockedApplication {
  readonly id: string;
  readonly version: number;
  readonly stage: Stage;
  readonly visible: boolean;
  readonly decidable: boolean;
}

export interface ListedApplication {
  readonly applicationId: string;
  readonly expectedVersion: number;
}

export interface SubmittedDecision extends ListedApplication {
  readonly decision: VacancyDeleteDecision;
}

export interface SubmittedList {
  readonly applications: readonly SubmittedDecision[];
  readonly readOnlyApplications: readonly ListedApplication[];
}

export interface PlannedClose {
  readonly applicationId: string;
  readonly storedVersion: number;
  readonly reasonCode: string;
  readonly comment: string | undefined;
}

export type DeletePlan =
  | { readonly refusal: 'VACANCY_HAS_ACTIVE_APPLICATIONS' | 'STALE_STATE' }
  | { readonly refusal: null; readonly closes: readonly PlannedClose[] };

function matches(
  stored: readonly LockedApplication[],
  submitted: readonly ListedApplication[],
) {
  const versions = new Map(
    submitted.map((item) => [item.applicationId, item.expectedVersion]),
  );
  return (
    versions.size === submitted.length &&
    versions.size === stored.length &&
    stored.every(({ id, version }) => versions.get(id) === version)
  );
}

export function planVacancyDelete(
  applications: readonly LockedApplication[],
  submitted: SubmittedList,
): DeletePlan {
  if (applications.some(({ stage }) => stage !== 'NEW'))
    return { refusal: 'VACANCY_HAS_ACTIVE_APPLICATIONS' };
  const listed = applications.filter(({ visible }) => visible);
  if (
    !matches(
      listed.filter(({ decidable }) => decidable),
      submitted.applications,
    ) ||
    !matches(
      listed.filter(({ decidable }) => !decidable),
      submitted.readOnlyApplications,
    )
  )
    return { refusal: 'STALE_STATE' };
  const decisions = new Map(
    submitted.applications.map((item) => [item.applicationId, item.decision]),
  );
  return {
    refusal: null,
    closes: applications.map(({ id, version }) => {
      const decision = decisions.get(id);
      return {
        applicationId: id,
        storedVersion: version,
        ...(decision?.action === 'REJECT'
          ? { reasonCode: decision.reasonCode, comment: decision.comment }
          : { reasonCode: VACANCY_DELETED_REASON, comment: undefined }),
      };
    }),
  };
}
