export const OFFER_STATUSES = [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
  'SUPERSEDED',
] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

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
export const OFFER_ADDITIONAL_TERMS_MAX = 2000;
export const OFFER_COMMENT_MAX = 500;
