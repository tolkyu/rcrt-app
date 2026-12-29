import { PROBATION_HISTORY_TYPES } from './candidate-history';

export const VACANCY_HISTORY_PAGE_SIZE = 30;

export const VACANCY_SUBJECT_EVENT_TYPES = [
  'vacancy.created',
  'vacancy.updated',
  'vacancy.status_changed',
  'vacancy.urgency_changed',
  'vacancy.priority_override_changed',
  'vacancy.team_lead_assigned',
  'vacancy.team_lead_changed',
  'vacancy.recruiter_assigned',
  'vacancy.recruiter_unassigned',
  'vacancy.deleted',
] as const;

export const APPLICATION_SUBJECT_EVENT_TYPES = [
  'application.created',
  'application.stage_changed',
  'application.force_moved',
  'application.owner_reassigned',
  'application.vacancy_changed',
  ...PROBATION_HISTORY_TYPES,
] as const;

export const VACANCY_HISTORY_EVENT_TYPES = [
  ...VACANCY_SUBJECT_EVENT_TYPES,
  'vacancy.bonus_changed',
  ...APPLICATION_SUBJECT_EVENT_TYPES,
] as const;
export type VacancyHistoryEventType =
  (typeof VACANCY_HISTORY_EVENT_TYPES)[number];
