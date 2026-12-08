import type { VacancyStatus } from '../../authz/types';

export type AddToVacancyRefusal =
  | 'VACANCY_NOT_OPEN'
  | 'CANDIDATE_VERTICAL_MISMATCH'
  | 'ACTIVE_APPLICATION_IN_GROUP';

export interface AddToVacancyFacts {
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyVerticalId: string;
  readonly candidateVerticalId: string;
  readonly activeInGroup: boolean;
}

export function addToVacancyRefusal(
  facts: AddToVacancyFacts,
): AddToVacancyRefusal | null {
  if (facts.vacancyStatus !== 'OPEN') return 'VACANCY_NOT_OPEN';
  if (facts.vacancyVerticalId !== facts.candidateVerticalId)
    return 'CANDIDATE_VERTICAL_MISMATCH';
  if (facts.activeInGroup) return 'ACTIVE_APPLICATION_IN_GROUP';
  return null;
}

export interface OwnerFacts {
  readonly sourcerId: string;
  readonly sourcerEligible: boolean;
  readonly candidateOwnerId: string;
  readonly candidateOwnerEligible: boolean;
  readonly requestedOwnerId: string | undefined;
  readonly requestedOwnerEligible: boolean;
}

export type OwnerChoice =
  | { readonly kind: 'OWNER'; readonly ownerId: string }
  | {
      readonly kind: 'REFUSED';
      readonly code: 'not_allowed' | 'required' | 'not_eligible';
    };

export function chooseApplicationOwner(facts: OwnerFacts): OwnerChoice {
  const fallback = facts.sourcerEligible
    ? facts.sourcerId
    : facts.candidateOwnerEligible
      ? facts.candidateOwnerId
      : null;
  if (fallback !== null)
    return facts.requestedOwnerId === undefined
      ? { kind: 'OWNER', ownerId: fallback }
      : { kind: 'REFUSED', code: 'not_allowed' };
  if (facts.requestedOwnerId === undefined)
    return { kind: 'REFUSED', code: 'required' };
  return facts.requestedOwnerEligible
    ? { kind: 'OWNER', ownerId: facts.requestedOwnerId }
    : { kind: 'REFUSED', code: 'not_eligible' };
}
