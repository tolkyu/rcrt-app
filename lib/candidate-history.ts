export const CANDIDATE_HISTORY_PAGE_SIZE = 30;
export const HISTORY_FILTERS = [
  'all',
  'stages',
  'fields',
  'files',
  'comments',
] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export const POLYGRAPH_HISTORY_TYPES = [
  'polygraph.assigned',
  'polygraph.scheduled',
  'polygraph.rescheduled',
  'polygraph.no_show',
  'polygraph.result_recorded',
  'polygraph.result_returned',
  'polygraph.reviewed',
  'polygraph.retake_requested',
  'polygraph.cancelled',
] as const;

export const OFFER_HISTORY_TYPES = [
  'offer.drafted',
  'offer.updated',
  'offer.letter_prepared',
  'offer.sent',
  'offer.accepted',
  'offer.declined',
  'offer.expired',
  'offer.superseded',
] as const;

export const PROBATION_HISTORY_TYPES = [
  'probation.started',
  'probation.passed',
  'probation.failed',
  'probation.corrected',
  'probation.reopened',
] as const;
export type ProbationHistoryType = (typeof PROBATION_HISTORY_TYPES)[number];

export const PROBATION_COMPANION_VIA = [
  'CONFIRM_FIRST_DAY',
  'PROBATION_PASS',
  'PROBATION_FAIL',
  'PROBATION_UNDO',
] as const;

const STAGE_TYPES = [
  ...PROBATION_HISTORY_TYPES,
  ...POLYGRAPH_HISTORY_TYPES,
  ...OFFER_HISTORY_TYPES,
  'application.created',
  'application.stage_changed',
  'application.force_moved',
  'application.tl_accepted',
  'application.team_lead_changed',
  'application.vacancy_changed',
  'application.handed_over',
  'application.handover_revoked',
  'application.reactivated',
  'interview.scheduled',
  'interview.completed',
  'interview.updated',
  'interview.result_recorded',
  'interview.reschedule_requested',
  'interview.reschedule_answered',
  'interview.reschedule_escalated',
  'interview.no_show',
] as const;
export const CLOSED_RESCHEDULE_OUTCOMES = [
  'CLOSED_BY_RESULT',
  'CLOSED_BY_NO_SHOW',
] as const;
export const SHOWN_RESCHEDULE_OUTCOMES = [
  'COUNTERED',
  ...CLOSED_RESCHEDULE_OUTCOMES,
] as const;

export const FLAG_EVENT_TYPES = [
  'candidate.flag_set',
  'candidate.flag_cleared',
] as const;
const FIELD_TYPES = ['candidate.updated', ...FLAG_EVENT_TYPES] as const;
const FILE_TYPES = [
  'candidate.photo_set',
  'candidate.photo_removed',
  'candidate.file_uploaded',
  'candidate.file_removed',
] as const;
const COMMENT_TYPES = ['comment.added'] as const;
export const BARE_HISTORY_TYPES = [
  ...COMMENT_TYPES,
  'candidate.created',
  'candidate.merged',
  'candidate.vertical_transferred',
  'candidate.deleted',
  'candidate.photo_set',
  'candidate.photo_removed',
  'application.owner_reassigned',
  'application.handed_over',
  'application.handover_revoked',
  'application.reactivated',
  'interview.reschedule_requested',
  'interview.reschedule_escalated',
] as const;

export const HISTORY_EVENT_TYPES = [
  ...STAGE_TYPES,
  ...FIELD_TYPES,
  ...FILE_TYPES,
  ...COMMENT_TYPES,
  'candidate.created',
  'candidate.merged',
  'candidate.vertical_transferred',
  'candidate.deleted',
  'application.owner_reassigned',
] as const;
export type HistoryEventType = (typeof HISTORY_EVENT_TYPES)[number];

const BY_FILTER: Record<HistoryFilter, readonly HistoryEventType[]> = {
  all: HISTORY_EVENT_TYPES,
  stages: STAGE_TYPES,
  fields: FIELD_TYPES,
  files: FILE_TYPES,
  comments: COMMENT_TYPES,
};

export function historyTypes(
  filter: HistoryFilter,
  canSeeFlags: boolean,
): HistoryEventType[] {
  return BY_FILTER[filter].filter(
    (type) =>
      canSeeFlags || !(FLAG_EVENT_TYPES as readonly string[]).includes(type),
  );
}
