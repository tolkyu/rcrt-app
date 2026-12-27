export const OPEN_POLYGRAPH_STATUSES = [
  'UNASSIGNED',
  'ASSIGNED',
  'SCHEDULED',
  'NO_SHOW',
  'PENDING_REVIEW',
  'RESULT_RETURNED',
] as const;

export const POLYGRAPH_STATUSES = [
  ...OPEN_POLYGRAPH_STATUSES,
  'PASSED',
  'FAILED',
  'NOT_CONFIRMED',
  'CANCELLED',
] as const;

export const POLYGRAPH_OUTCOMES = ['PASS', 'FAIL'] as const;

export const POLYGRAPH_STATES = [
  'UNASSIGNED',
  'ASSIGNED',
  'SCHEDULED',
  'AWAITING_RESULT',
  'NEEDS_NEW_TIME',
  'AWAITING_REVIEW',
  'RETURNED',
  'DECIDED',
  'CANCELLED',
] as const;

export const isUnfinishedPolygraph = (
  polygraph:
    { readonly state: (typeof POLYGRAPH_STATES)[number] } | null | undefined,
) =>
  polygraph != null &&
  polygraph.state !== 'DECIDED' &&
  polygraph.state !== 'CANCELLED';

export const POLYGRAPH_CONFLICT_CODES = [
  'INVALID_TRANSITION',
  'STALE_STATE',
  'VACANCY_ON_HOLD',
  'VACANCY_NOT_OPEN',
  'POLYGRAPH_NOT_STARTED',
  'POLYGRAPH_STARTED',
  'POLYGRAPH_NOT_ASSIGNED',
  'FILE_NOT_READY',
  'FILE_CHANGED',
  'LOCATION_NAME_TAKEN',
  'USER_HAS_OPEN_WORK',
] as const;

export const POLYGRAPH_FIELD_CODES = [
  'time_in_past',
  'nothing_changed',
  'not_eligible',
  'unknown_reason',
  'FILE_REQUIRED',
  'FILE_CONTENT_MISMATCH',
] as const;

export const POLYGRAPH_DURATION_MINUTES = 60;
export const POLYGRAPH_PLACE_NAME_MAX = 100;
export const POLYGRAPH_DIRECTIONS_MAX = 500;
export const POLYGRAPH_PLACE_WRITE_RATE_LIMIT = {
  perUser: 30,
  windowSeconds: 60,
} as const;
export const POLYGRAPH_REVIEW_DECISIONS = ['CONFIRM', 'NOT_CONFIRM'] as const;
export const POLYGRAPH_FAILED_REASON = 'POLYGRAPH_FAILED';
export const POLYGRAPH_REVIEW_COMMENT_MAX = 2000;
export const POLYGRAPH_RETURN_COMMENT_MAX = 2000;
export const POLYGRAPH_RETAKE_COMMENT_MAX = 2000;
export const POLYGRAPH_CITY_MAX = 100;
export const POLYGRAPH_ADDRESS_MAX = 200;
export const POLYGRAPH_NO_SHOW_COMMENT_MAX = 2000;
export const POLYGRAPH_RESULT_COMMENT_MAX = 2000;
export const POLYGRAPH_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const POLYGRAPH_FILE_MIME = 'application/pdf';
export const POLYGRAPH_FILE_NAME = 'result.pdf';
export const POLYGRAPH_HR_ROLES = ['HEAD_HR', 'HR'] as const;

export const isPolygraphHrAssignment = (assignment: {
  readonly role: string;
}) => POLYGRAPH_HR_ROLES.some((role) => role === assignment.role);
export const POLYGRAPH_QUEUE_PAGE = 30;
