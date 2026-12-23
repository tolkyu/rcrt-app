import type { VacancyStatus } from '../../authz/types';

interface VacancyPolicy {
  readonly advance: boolean;
  readonly changeInterview: boolean;
  readonly moveBack: boolean;
  readonly sendLetters: boolean;
}

const CLOSED: VacancyPolicy = {
  advance: false,
  changeInterview: false,
  moveBack: false,
  sendLetters: false,
};

const POLICIES: Record<VacancyStatus, VacancyPolicy> = {
  DRAFT: CLOSED,
  OPEN: {
    advance: true,
    changeInterview: true,
    moveBack: true,
    sendLetters: true,
  },
  ON_HOLD: {
    advance: false,
    changeInterview: true,
    moveBack: true,
    sendLetters: false,
  },
  CANCELLED: CLOSED,
  FILLED: {
    advance: false,
    changeInterview: true,
    moveBack: true,
    sendLetters: true,
  },
};

export function vacancyPolicy(status: VacancyStatus): VacancyPolicy {
  return POLICIES[status];
}
