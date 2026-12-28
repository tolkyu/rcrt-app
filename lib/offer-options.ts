export const OFFER_STATUSES = [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
  'SUPERSEDED',
] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const OFFER_VIEW_STATES = [
  ...OFFER_STATUSES,
  'NONE',
  'PREPARING',
] as const;

export const OFFER_BLOCK_REASONS = ['NO_HEAD_HR', 'VACANCY_NOT_OPEN'] as const;

export const OFFER_SUPERSEDED_CAUSES = [
  'NEW_VERSION',
  'CLOSED',
  'MOVED_BACK',
] as const;
export type OfferSupersededCause = (typeof OFFER_SUPERSEDED_CAUSES)[number];

export const OFFER_GROSS_NET = ['GROSS', 'NET'] as const;
export const OFFER_PAY_PERIODS = ['MONTH', 'YEAR'] as const;

export const OFFER_PROBATION_DAYS_MIN = 30;
export const OFFER_PROBATION_DAYS_MAX = 90;
export const OFFER_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const OFFER_FILE_MIME = 'application/pdf';
export const OFFER_ADDITIONAL_TERMS_MAX = 2000;
export const OFFER_ADDITIONAL_TERMS_MAX_LINES = 40;
export const OFFER_COMMENT_MAX = 500;
export const OFFER_TEMPLATE_LINE_MAX = 200;
export const OFFER_TEMPLATE_WRITE_RATE_LIMIT = {
  perUser: 30,
  windowSeconds: 60,
} as const;
export const OFFER_PREVIEW_RATE_LIMIT = {
  perUser: 10,
  windowSeconds: 60,
} as const;
