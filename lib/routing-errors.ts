export const ROUTING_CONFLICT_TEXT = {
  ROUTING_NO_VACANCY: 'noVacancy',
  ROUTING_CHOICE_CHANGED: 'choiceChanged',
  ALREADY_PASSED_ON: 'alreadyPassed',
  TL_REJECTED_RECENTLY: 'rejectedRecently',
  ACTIVE_IN_OTHER_GROUP: 'activeElsewhere',
  VACANCY_NOT_ELIGIBLE: 'notEligible',
  ROUTING_OFFER_UNAVAILABLE: 'offerUnavailable',
  VACANCY_CLOSED: 'vacancyClosed',
} as const;
export type RoutingConflictCode = keyof typeof ROUTING_CONFLICT_TEXT;
