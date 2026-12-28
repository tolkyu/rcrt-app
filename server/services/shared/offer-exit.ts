import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { offerExit, type OfferExit } from '../../domain/offer/exit';
import type { LockedApplication } from '../../repositories/application-transition';
import {
  expireOffer,
  lockOfferVersions,
  supersedeOffers,
} from '../../repositories/offer';
import { lifecycleOf } from './offer-lifecycle';
import { assertOfferApplied, recordOfferWrite } from './offer-record';

export async function exitOffers(
  tx: DbExecutor,
  ctx: RequestContext,
  locked: LockedApplication,
  to: OfferExit,
  now: Date,
): Promise<void> {
  const versions = await lockOfferVersions(tx, locked.id);
  const actorId = ctx.auth.userId;
  for (const write of offerExit(versions.map(lifecycleOf), to, {
    now: () => now,
  })) {
    if (write.type !== 'expired' && write.type !== 'superseded')
      throw new Error(`UNEXPECTED_OFFER_EXIT_WRITE ${write.type}`);
    const offer = versions.find(({ id }) => id === write.offerId)!;
    const { id: offerId, versionNo } = offer;
    assertOfferApplied(
      write.type === 'expired'
        ? await expireOffer(tx, offerId, now)
        : (await supersedeOffers(
            tx,
            [offerId],
            { cause: write.cause, by: actorId, comment: write.comment },
            now,
          )) === 1,
    );
    await recordOfferWrite(
      tx,
      ctx,
      locked,
      write.type === 'expired'
        ? { type: 'expired', offerId, versionNo }
        : {
            type: 'superseded',
            offerId,
            versionNo,
            wasSent: offer.sentAt !== null,
            commented: write.comment !== null,
          },
    );
  }
}
