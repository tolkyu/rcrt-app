export const ACTIVE_APPLICATION_STAGES = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
  'PROBATION',
] as const;
export const APPLICATION_STAGES = [
  ...ACTIVE_APPLICATION_STAGES,
  'PROBATION_PASSED',
  'REJECTED',
  'WITHDRAWN',
  'PROBATION_FAILED',
] as const;
export const CANDIDATE_SOURCE_CHANNELS = [
  'LINKEDIN',
  'DJINNI',
  'TELEGRAM',
  'REFERRAL',
  'OTHER',
] as const;
/** Longest owner or vacancy list the filter-options endpoint returns; the newest vacancies and the first names by Ukrainian collation win. */
export const CANDIDATE_OPTIONS_MAX = 500;
