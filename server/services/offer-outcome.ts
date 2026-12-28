import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  AcceptOfferInput,
  DeclineOfferInput,
} from '../../lib/schemas/offer';
import type { RequestContext } from '../context/request-context';
import {
  OFFER_DECLINE_REASON_CODES,
  type OfferDeclineReason,
} from '../domain/offer/rules';
import { ValidationError } from '../http/errors';
import { acceptOffer, declineOffer } from '../repositories/offer';
import { writeApplicationRecord } from './shared/application-record-write';
import { assertOfferApplied } from './shared/offer-record';
import { lockedOfferWrite, offerChange } from './shared/offer-write';

export const acceptOfferVersion = (
  ctx: RequestContext,
  applicationId: string,
  body: AcceptOfferInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'offer.accept',
    permissions: ['offer.outcome.record'],
    body,
    write: async (step) => {
      const { offerId, confirmedStartDate } = body;
      const { write, versionNo } = await lockedOfferWrite(
        step,
        { type: 'accept', offerId, confirmedStartDate },
        'accepted',
      );
      assertOfferApplied(
        await acceptOffer(
          step.tx,
          offerId,
          {
            answeredOn: write.answeredOn,
            confirmedStartDate,
            outcomeRecordedBy: step.authors.auth.userId,
          },
          write.acceptedAt,
        ),
      );
      return offerChange(step, [{ type: 'accepted', offerId, versionNo }]);
    },
  });

const isDeclineReason = (code: string): code is OfferDeclineReason =>
  (OFFER_DECLINE_REASON_CODES as readonly string[]).includes(code);

export const declineOfferVersion = (
  ctx: RequestContext,
  applicationId: string,
  body: DeclineOfferInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'offer.decline',
    permissions: ['offer.outcome.record'],
    body,
    write: async (step) => {
      const { offerId, reasonCode, comment } = body;
      if (!isDeclineReason(reasonCode))
        throw new ValidationError([
          { path: 'body.reasonCode', code: 'unknown_reason' },
        ]);
      const { write, versionNo } = await lockedOfferWrite(
        step,
        {
          type: 'decline',
          offerId,
          reasonCode,
          ...(comment ? { comment } : {}),
        },
        'declined',
      );
      assertOfferApplied(
        await declineOffer(
          step.tx,
          offerId,
          {
            answeredOn: write.answeredOn,
            declineReasonCode: write.reasonCode,
            declineComment: write.comment,
            outcomeRecordedBy: step.authors.auth.userId,
          },
          write.declinedAt,
        ),
      );
      return offerChange(step, [{ type: 'declined', offerId, versionNo }]);
    },
  });
