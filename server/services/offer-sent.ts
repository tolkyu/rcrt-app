import type { ApplicationDto } from '../../lib/schemas/application';
import type { MarkOfferSentInput } from '../../lib/schemas/offer';
import type { RequestContext } from '../context/request-context';
import { markOfferSent } from '../repositories/offer';
import { writeApplicationRecord } from './shared/application-record-write';
import { assertOfferApplied } from './shared/offer-record';
import { lockedOfferWrite, offerChange } from './shared/offer-write';

export const markOfferVersionSent = (
  ctx: RequestContext,
  applicationId: string,
  body: MarkOfferSentInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'offer.mark_sent',
    permissions: ['offer.send'],
    body,
    write: async (step) => {
      const { write, versionNo } = await lockedOfferWrite(
        step,
        { type: 'markSent', offerId: body.offerId },
        'sent',
      );
      const { offerId, sentAt } = write;
      assertOfferApplied(
        await markOfferSent(step.tx, offerId, step.authors.auth.userId, sentAt),
      );
      return offerChange(step, [{ type: 'sent', offerId, versionNo }]);
    },
  });
