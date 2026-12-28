import { ApiError } from './api-client';
import type { OfferConflictCode, OfferUnavailableCode } from './offer-errors';

type RefusalCode =
  | Exclude<OfferConflictCode, 'STALE_STATE' | 'INVALID_TRANSITION'>
  | OfferUnavailableCode;

const KEYS = {
  VACANCY_ON_HOLD: 'vacancyNotOpen',
  VACANCY_NOT_OPEN: 'vacancyNotOpen',
  OFFER_EXPIRED: 'expired',
  OFFER_LETTER_MISSING: 'letterRequired',
  OFFER_LETTER_OUTDATED: 'letterOutdated',
  OFFER_LETTER_NOT_DUE: 'letterNotDue',
  OFFER_TEMPLATE_MISSING: 'templateMissing',
  OFFER_TEMPLATE_CHANGED: 'templateChanged',
  OFFER_SIGNER_MISSING: 'signerMissing',
  OFFER_RENDER_FAILED: 'renderFailed',
} as const satisfies Record<RefusalCode, string>;

const isRefusalCode = (code: string): code is RefusalCode =>
  Object.hasOwn(KEYS, code);

export const offerErrorKey = (error: unknown) =>
  error instanceof ApiError && isRefusalCode(error.code)
    ? KEYS[error.code]
    : null;
