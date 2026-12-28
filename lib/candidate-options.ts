export const ACTIVE_APPLICATION_STAGES = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
  'PROBATION',
] as const;
export const HR_APPLICATION_STAGES = ['POLYGRAPH', 'OFFER'] as const;

export const isHrStage = (stage: string | null): boolean =>
  HR_APPLICATION_STAGES.some((value) => value === stage);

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
export const CANDIDATE_OPTIONS_MAX = 500;
export const CANDIDATE_FULL_NAME_MIN = 2;
export const CANDIDATE_FULL_NAME_MAX = 200;
export const CANDIDATE_TEXT_MAX = 200;
export const CANDIDATE_TAG_MAX = 30;
export const CANDIDATE_TAGS_MAX = 20;
export const CANDIDATE_PORTFOLIO_MAX = 5;
export const CONSENT_DATE_MIN = '1900-01-01';
export const CANDIDATE_EDIT_FIELDS = [
  'fullName',
  'email',
  'phone',
  'telegram',
  'linkedinUrl',
  'portfolioUrls',
  'location',
  'currentCompany',
  'currentTitle',
  'expectedSalary',
  'summaryDoc',
  'tags',
  'sourceChannel',
  'consentGivenOn',
] as const;
export type CandidateEditField = (typeof CANDIDATE_EDIT_FIELDS)[number];

export const TEAM_LEAD_MOVABLE_STAGES = [
  'NEW',
  'IN_WORK',
  'PROBATION',
] as const;
