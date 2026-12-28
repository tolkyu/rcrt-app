import { kyivDate } from '../../../lib/kyiv-date';
import type { Clock } from '../clock';
import type { KyivDate } from '../pipeline/working-days';
import { offerRefusal, type OfferRefusal } from './gate';
import {
  isLapsed,
  latestOffer,
  type OfferCaseFacts,
  type OfferFacts,
  type OfferTerms,
} from './model';
import {
  declineCommentRequired,
  versionAction,
  type OfferAction,
  type OfferDeclineReason,
  type OfferVersionAction,
} from './rules';
import { expireWrite, supersedeWrites } from './supersede';
import { validity } from './validity';
import type { OfferWrite } from './writes';

export type OfferCommand =
  | {
      readonly type: 'createVersion';
      readonly terms?: OfferTerms;
      readonly comment?: string;
    }
  | {
      readonly type: 'edit';
      readonly offerId: string;
      readonly terms: OfferTerms;
    }
  | {
      readonly type: 'formLetter';
      readonly offerId: string;
      readonly letterDate: KyivDate;
      readonly validityDays: number;
    }
  | { readonly type: 'markSent'; readonly offerId: string }
  | {
      readonly type: 'accept';
      readonly offerId: string;
      readonly confirmedStartDate: KyivDate;
    }
  | {
      readonly type: 'decline';
      readonly offerId: string;
      readonly reasonCode: OfferDeclineReason;
      readonly comment?: string;
    }
  | { readonly type: 'expire'; readonly offerId: string };

type TargetCommand = Exclude<
  OfferCommand,
  { type: 'createVersion' | 'expire' }
>;

export type OfferRefusalField =
  | 'terms'
  | 'startDate'
  | 'letterDate'
  | 'signerId'
  | 'confirmedStartDate'
  | 'comment';

export type OfferPlan =
  | { readonly ok: true; readonly writes: readonly OfferWrite[] }
  | {
      readonly ok: false;
      readonly code: OfferRefusal;
      readonly field?: OfferRefusalField;
    };

const refuse = (code: OfferRefusal, field?: OfferRefusalField): OfferPlan =>
  field ? { ok: false, code, field } : { ok: false, code };
const write = (...writes: OfferWrite[]): OfferPlan => ({ ok: true, writes });

const TARGET_ACTION: Record<TargetCommand['type'], OfferAction> = {
  edit: 'EDIT',
  formLetter: 'FORM_LETTER',
  markSent: 'MARK_SENT',
  accept: 'ACCEPT',
  decline: 'DECLINE',
};

const TERM_KEYS = [
  'amountMinor',
  'currency',
  'grossNet',
  'period',
  'startDate',
  'probationDays',
  'additionalTerms',
] as const satisfies readonly (keyof OfferTerms)[];

const sameTerms = (a: OfferTerms, b: OfferTerms) =>
  TERM_KEYS.every((key) => a[key] === b[key]);

function replacement(
  latest: OfferFacts,
  action: OfferVersionAction,
  comment: string,
  now: Date,
): readonly OfferWrite[] {
  if (latest.status === 'SENT')
    return supersedeWrites(latest, 'NEW_VERSION', now);
  return action === 'REPLACE_ACCEPTED'
    ? supersedeWrites(latest, 'NEW_VERSION', now, comment)
    : [];
}

function createPlan(
  offers: readonly OfferFacts[],
  command: Extract<OfferCommand, { type: 'createVersion' }>,
  facts: OfferCaseFacts,
  now: Date,
): OfferPlan {
  const action = versionAction(offers, now);
  if (!action) return refuse('INVALID_TRANSITION');
  const refusal = offerRefusal(offers, action, facts, now);
  if (refusal) return refuse(refusal);
  const latest = latestOffer(offers);
  const terms = command.terms ?? latest?.terms;
  if (!terms) return refuse('required', 'terms');
  if (command.terms && command.terms.startDate < kyivDate(now))
    return refuse('date_in_past', 'startDate');
  const comment = command.comment?.trim() ?? '';
  if (action === 'REPLACE_ACCEPTED' && !comment)
    return refuse('required', 'comment');
  return write(...(latest ? replacement(latest, action, comment, now) : []), {
    type: 'drafted',
    versionNo: (latest?.versionNo ?? 0) + 1,
    terms,
  });
}

function targetPlan(
  latest: OfferFacts,
  command: TargetCommand,
  now: Date,
): OfferPlan {
  const { offerId } = command;
  const today = kyivDate(now);
  switch (command.type) {
    case 'edit':
      if (command.terms.startDate < today)
        return refuse('date_in_past', 'startDate');
      return sameTerms(latest.terms, command.terms)
        ? refuse('nothing_changed')
        : write({ type: 'updated', offerId, terms: command.terms });
    case 'formLetter': {
      const { letterDate, validityDays } = command;
      if (letterDate < today) return refuse('date_in_past', 'letterDate');
      if (latest.terms.startDate < letterDate)
        return refuse('before_letter_date', 'startDate');
      return write({
        type: 'letter_prepared',
        offerId,
        letterDate,
        validityDays,
        ...validity(letterDate, validityDays),
      });
    }
    case 'markSent':
      return write({ type: 'sent', offerId, sentAt: now });
    case 'accept': {
      const { confirmedStartDate } = command;
      if (latest.term && confirmedStartDate < latest.term.letterDate)
        return refuse('before_letter_date', 'confirmedStartDate');
      return write({
        type: 'accepted',
        offerId,
        confirmedStartDate,
        answeredOn: today,
        acceptedAt: now,
      });
    }
    case 'decline': {
      const comment = command.comment?.trim() || null;
      if (!comment && declineCommentRequired(command.reasonCode))
        return refuse('required', 'comment');
      return write({
        type: 'declined',
        offerId,
        reasonCode: command.reasonCode,
        comment,
        answeredOn: today,
        declinedAt: now,
      });
    }
    default: {
      const unreachable: never = command;
      throw new Error(`Unhandled command ${JSON.stringify(unreachable)}`);
    }
  }
}

export function offerPlan(
  offers: readonly OfferFacts[],
  command: OfferCommand,
  facts: OfferCaseFacts,
  clock: Clock,
): OfferPlan {
  const now = clock.now();
  if (command.type === 'createVersion')
    return createPlan(offers, command, facts, now);
  const latest = latestOffer(offers);
  if (!latest) return refuse('INVALID_TRANSITION');
  if (latest.id !== command.offerId) return refuse('STALE_STATE');
  if (command.type === 'expire')
    return facts.stage === 'OFFER' && isLapsed(latest, now)
      ? write(expireWrite(latest.id, now))
      : refuse('INVALID_TRANSITION');
  const refusal = offerRefusal(offers, TARGET_ACTION[command.type], facts, now);
  if (refusal)
    return refuse(refusal, refusal === 'not_eligible' ? 'signerId' : undefined);
  return targetPlan(latest, command, now);
}
