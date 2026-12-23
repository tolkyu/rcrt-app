export const INTERVIEW_KINDS = ['SCREENING', 'TL_INTERVIEW'] as const;
export const INTERVIEW_STATUSES = [
  'SCHEDULED',
  'RESCHEDULE_PENDING',
  'COMPLETED',
  'NO_SHOW_CANDIDATE',
  'NO_SHOW_TL',
  'CANCELLED',
] as const;
export const INTERVIEW_RESULTS = ['PASS', 'REJECT'] as const;
export const INTERVIEW_DURATION_MIN = 5;
export const INTERVIEW_DURATION_MAX = 480;
export const INTERVIEW_DURATION_DEFAULT = 45;
export const MEET_URL_PATTERN =
  '^https://meet\\.google\\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}$';
export const CLOSED_APPLICATION_STAGES = [
  'REJECTED',
  'WITHDRAWN',
  'PROBATION_FAILED',
] as const;
export const TL_REMIND_WORKING_DAYS = 2;
export const TL_ESCALATE_WORKING_DAYS = 4;
export const HANDOVER_WINDOW_SECONDS = 5;
export const CANDIDATE_EMAIL_TYPES = [
  'SCREENING_INVITE',
  'SCREENING_CHANGED',
  'TL_INVITE',
  'TL_CHANGED',
  'TL_REMINDER_24H',
  'TL_REMINDER_1H',
] as const;
export type CandidateEmailType = (typeof CANDIDATE_EMAIL_TYPES)[number];
