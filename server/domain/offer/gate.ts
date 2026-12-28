import { kyivDate } from '../../../lib/kyiv-date';
import {
  effectiveStatus,
  latestOffer,
  type OfferCaseFacts,
  type OfferFacts,
} from './model';
import {
  vacancyRefusal,
  versionAction,
  type OfferAction,
  type VacancyRefusal,
} from './rules';

export type OfferRefusal =
  | VacancyRefusal
  | 'INVALID_TRANSITION'
  | 'STALE_STATE'
  | 'OFFER_EXPIRED'
  | 'OFFER_LETTER_MISSING'
  | 'OFFER_LETTER_OUTDATED'
  | 'OFFER_LETTER_NOT_DUE'
  | 'OFFER_SIGNER_MISSING'
  | 'required'
  | 'date_in_past'
  | 'before_letter_date'
  | 'nothing_changed';

function stateRefusal(
  offers: readonly OfferFacts[],
  action: OfferAction,
  now: Date,
): OfferRefusal | null {
  const latest = latestOffer(offers);
  const status = latest && effectiveStatus(latest, now);
  switch (action) {
    case 'CREATE':
    case 'NEW_VERSION':
    case 'REPLACE_SENT':
    case 'REPLACE_ACCEPTED':
      return versionAction(offers, now) === action
        ? null
        : 'INVALID_TRANSITION';
    case 'EDIT':
    case 'FORM_LETTER':
    case 'MARK_SENT':
      return status === 'DRAFT' ? null : 'INVALID_TRANSITION';
    case 'ACCEPT':
    case 'DECLINE':
      if (status === 'EXPIRED') return 'OFFER_EXPIRED';
      return status === 'SENT' ? null : 'INVALID_TRANSITION';
    default: {
      const unreachable: never = action;
      throw new Error(`Unhandled action ${String(unreachable)}`);
    }
  }
}

function letterRefusal(
  offers: readonly OfferFacts[],
  now: Date,
): OfferRefusal | null {
  const term = latestOffer(offers)?.term;
  if (!term) return 'OFFER_LETTER_MISSING';
  const today = kyivDate(now);
  if (today < term.letterDate) return 'OFFER_LETTER_NOT_DUE';
  return today > term.validThrough ? 'OFFER_LETTER_OUTDATED' : null;
}

export function offerRefusal(
  offers: readonly OfferFacts[],
  action: OfferAction,
  facts: OfferCaseFacts,
  now: Date,
): OfferRefusal | null {
  if (facts.stage !== 'OFFER') return 'INVALID_TRANSITION';
  const refusal =
    stateRefusal(offers, action, now) ??
    vacancyRefusal(
      action,
      facts.vacancyDeleted ? 'CANCELLED' : facts.vacancyStatus,
    );
  if (refusal) return refusal;
  if (action === 'FORM_LETTER' && !facts.verticalHasHeadHr)
    return 'OFFER_SIGNER_MISSING';
  return action === 'MARK_SENT' ? letterRefusal(offers, now) : null;
}
