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
export const PENDING_RESCHEDULE_STATUSES = [
  'PENDING_RECRUITER',
  'PENDING_TL',
] as const;
export const RESCHEDULE_STATUSES = [
  ...PENDING_RESCHEDULE_STATUSES,
  'CONFIRMED',
  'CANCELLED',
] as const;
export const RESCHEDULE_CLOSED_REASONS = [
  'SUPERSEDED',
  'TIME_CHANGED',
  'NO_SHOW',
  'CLOSED',
] as const;
export const RESCHEDULE_SLOTS_MIN = 1;
export const RESCHEDULE_SLOTS_MAX = 3;
export const DELIVERY_STATUSES = [
  'PENDING',
  'RETRY',
  'SENT',
  'DELIVERED',
  'BOUNCED',
  'FAILED',
  'CANCELLED',
  'SKIPPED',
  'MANUAL_REQUIRED',
  'SENT_MANUALLY',
] as const;
export const DELIVERY_RECIPIENT_KINDS = ['USER', 'CANDIDATE'] as const;
export const DELIVERY_ATTEMPTS_MAX = 8;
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
  'SCREENING_LINK_CHANGED',
  'TL_INVITE',
  'TL_CHANGED',
  'TL_LINK_CHANGED',
  'TL_REMINDER_24H',
  'TL_REMINDER_1H',
] as const;
export type CandidateEmailType = (typeof CANDIDATE_EMAIL_TYPES)[number];
export interface DeliveryParams {
  readonly startsAt?: string;
}
export const DELIVERY_UNCERTAIN_CODES = [
  'IN_FLIGHT',
  'TIMEOUT',
  'UNAVAILABLE',
  'KEY_REUSED',
] as const;
export const isUncertainDelivery = (lastErrorCode: string | null): boolean =>
  (DELIVERY_UNCERTAIN_CODES as readonly (string | null)[]).includes(
    lastErrorCode,
  );
