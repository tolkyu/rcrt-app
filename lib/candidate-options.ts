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
export const CANDIDATE_OPTIONS_MAX = 500;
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
