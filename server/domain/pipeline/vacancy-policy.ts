import type { VacancyStatus } from '../../authz/types';

interface VacancyPolicy {
  readonly advance: boolean;
  readonly changeInterview: boolean;
  readonly moveBack: boolean;
}

const CLOSED: VacancyPolicy = {
  advance: false,
  changeInterview: false,
  moveBack: false,
};

const POLICIES: Record<VacancyStatus, VacancyPolicy> = {
  DRAFT: CLOSED,
  OPEN: {
    advance: true,
    changeInterview: true,
    moveBack: true,
  },
  ON_HOLD: {
    advance: false,
    changeInterview: true,
    moveBack: true,
  },
  CANCELLED: CLOSED,
  FILLED: {
    advance: false,
    changeInterview: true,
    moveBack: true,
  },
};

export function vacancyPolicy(status: VacancyStatus): VacancyPolicy {
  return POLICIES[status];
}
