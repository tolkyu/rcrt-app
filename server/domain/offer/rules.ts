import type { PermissionCode } from '../../authz/permissions';
import type { VacancyStatus } from '../../authz/types';
import {
  effectiveStatus,
  latestOffer,
  type OfferFacts,
  type OfferStatus,
} from './model';

export const OFFER_DECLINE_REASON_CODES = [
  'OFFER_DECLINED_BY_CANDIDATE',
  'SALARY_MISMATCH',
  'OTHER',
] as const;

export type OfferDeclineReason = (typeof OFFER_DECLINE_REASON_CODES)[number];

export const declineCommentRequired = (reason: OfferDeclineReason): boolean =>
  reason === 'OTHER';

export type OfferVersionAction =
  'CREATE' | 'NEW_VERSION' | 'REPLACE_SENT' | 'REPLACE_ACCEPTED';

export type OfferAction =
  | OfferVersionAction
  | 'EDIT'
  | 'FORM_LETTER'
  | 'MARK_SENT'
  | 'ACCEPT'
  | 'DECLINE';

export const OFFER_PERMISSIONS = {
  CREATE: 'offer.draft',
  NEW_VERSION: 'offer.draft',
  REPLACE_SENT: 'offer.send',
  REPLACE_ACCEPTED: 'offer.send',
  EDIT: 'offer.draft',
  FORM_LETTER: 'offer.send',
  MARK_SENT: 'offer.send',
  ACCEPT: 'offer.outcome.record',
  DECLINE: 'offer.outcome.record',
} as const satisfies Record<OfferAction, PermissionCode>;

const VERSION_ACTION: Record<OfferStatus, OfferVersionAction | null> = {
  DRAFT: null,
  SENT: 'REPLACE_SENT',
  ACCEPTED: 'REPLACE_ACCEPTED',
  DECLINED: 'NEW_VERSION',
  EXPIRED: 'NEW_VERSION',
  SUPERSEDED: 'NEW_VERSION',
};

export function versionAction(
  offers: readonly OfferFacts[],
  now: Date,
): OfferVersionAction | null {
  const latest = latestOffer(offers);
  return latest ? VERSION_ACTION[effectiveStatus(latest, now)] : 'CREATE';
}

export type VacancyRefusal = 'VACANCY_ON_HOLD' | 'VACANCY_NOT_OPEN';

type VacancyGate = 'DRAFTING' | 'COMMITTING' | 'CLOSING';
type VacancyRefusals = Partial<Record<VacancyStatus, VacancyRefusal>>;

const VACANCY_REFUSALS: Record<VacancyGate, VacancyRefusals> = {
  DRAFTING: { DRAFT: 'VACANCY_NOT_OPEN', CANCELLED: 'VACANCY_NOT_OPEN' },
  COMMITTING: {
    DRAFT: 'VACANCY_NOT_OPEN',
    ON_HOLD: 'VACANCY_ON_HOLD',
    FILLED: 'VACANCY_NOT_OPEN',
    CANCELLED: 'VACANCY_NOT_OPEN',
  },
  CLOSING: {},
};

const ACTION_GATE: Record<OfferAction, VacancyGate> = {
  CREATE: 'DRAFTING',
  NEW_VERSION: 'DRAFTING',
  REPLACE_SENT: 'DRAFTING',
  REPLACE_ACCEPTED: 'COMMITTING',
  EDIT: 'DRAFTING',
  FORM_LETTER: 'COMMITTING',
  MARK_SENT: 'COMMITTING',
  ACCEPT: 'COMMITTING',
  DECLINE: 'CLOSING',
};

export const vacancyRefusal = (
  action: OfferAction,
  status: VacancyStatus,
): VacancyRefusal | null =>
  VACANCY_REFUSALS[ACTION_GATE[action]][status] ?? null;
