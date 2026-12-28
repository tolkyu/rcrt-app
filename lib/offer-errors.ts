export const OFFER_CONFLICT_CODES = [
  'INVALID_TRANSITION',
  'STALE_STATE',
  'VACANCY_ON_HOLD',
  'VACANCY_NOT_OPEN',
  'OFFER_EXPIRED',
  'OFFER_LETTER_MISSING',
  'OFFER_LETTER_OUTDATED',
  'OFFER_LETTER_NOT_DUE',
  'OFFER_TEMPLATE_MISSING',
  'OFFER_TEMPLATE_CHANGED',
  'OFFER_SIGNER_MISSING',
] as const;
export type OfferConflictCode = (typeof OFFER_CONFLICT_CODES)[number];

export const OFFER_FIELD_CODES = [
  'required',
  'positive',
  'date_in_past',
  'before_letter_date',
  'probation_range',
  'not_eligible',
  'unknown_reason',
  'unknown_field',
  'nothing_changed',
  'too_many_fields',
  'unsupported_char',
  'too_many_lines',
] as const;
export type OfferFieldCode = (typeof OFFER_FIELD_CODES)[number];

export const OFFER_UNAVAILABLE_CODES = ['OFFER_RENDER_FAILED'] as const;
export type OfferUnavailableCode = (typeof OFFER_UNAVAILABLE_CODES)[number];
