export const CANDIDATE_HISTORY_PAGE_SIZE = 30;
export const HISTORY_FILTERS = ['all', 'stages', 'fields', 'files'] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

const STAGE_TYPES = [
  'application.created',
  'application.stage_changed',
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
export const BARE_HISTORY_TYPES = [
  'candidate.created',
  'candidate.merged',
  'candidate.vertical_transferred',
  'candidate.deleted',
  'candidate.photo_set',
  'candidate.photo_removed',
  'application.owner_reassigned',
] as const;

/** Default-deny: only these types ever reach a card; interview, offer, bonus and comment events join with their phases. */
export const HISTORY_EVENT_TYPES = [
  ...STAGE_TYPES,
  ...FIELD_TYPES,
  ...FILE_TYPES,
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
};

/** Flag events are bonus context (N-13): only readers who see the flag may see them. */
export function historyTypes(
  filter: HistoryFilter,
  canSeeFlags: boolean,
): HistoryEventType[] {
  return BY_FILTER[filter].filter(
    (type) =>
      canSeeFlags || !(FLAG_EVENT_TYPES as readonly string[]).includes(type),
  );
}
