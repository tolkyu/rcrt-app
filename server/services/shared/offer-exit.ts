import { writeAudit } from '../../audit';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { offerExit, type OfferExit } from '../../domain/offer/exit';
import { appendEvent } from '../../events';
import { ConflictError } from '../../http/errors';
import type { LockedApplication } from '../../repositories/application-transition';
import { headHrOfVertical } from '../../repositories/event-addressees';
import {
  expireOffer,
  lockOfferVersionsWithTerms,
  supersedeOffers,
} from '../../repositories/offer';
import { addressees } from './addressees';
import { toOfferFacts } from './offer-facts';

export async function exitOffers(
  tx: DbExecutor,
  ctx: RequestContext,
  locked: LockedApplication,
  to: OfferExit,
  now: Date,
): Promise<void> {
  const offers = (await lockOfferVersionsWithTerms(tx, locked.id)).map(
    toOfferFacts,
  );
  const actorId = ctx.auth.userId;
  for (const write of offerExit(offers, to, { now: () => now })) {
    if (write.type !== 'expired' && write.type !== 'superseded')
      throw new Error(`UNEXPECTED_OFFER_EXIT_WRITE ${write.type}`);
    const offer = offers.find(({ id }) => id === write.offerId)!;
    const applied =
      write.type === 'expired'
        ? await expireOffer(tx, offer.id, now)
        : (await supersedeOffers(
            tx,
            [offer.id],
            { cause: write.cause, by: actorId, comment: write.comment },
            now,
          )) === 1;
    if (!applied) throw new ConflictError('STALE_STATE');

    const recipients = await addressees(tx, {
      verticalId: locked.verticalId,
      actorId,
      ...(write.type === 'expired'
        ? {
            userIds: [locked.ownerId],
            among: headHrOfVertical(tx, locked.verticalId, actorId),
          }
        : {
            userIds: offer.sentAt ? [locked.ownerId, locked.teamLeadId] : [],
          }),
    });
    const author = write.type === 'expired' ? { ...ctx, auth: null } : ctx;
    const type = `offer.${write.type}` as const;
    await appendEvent(tx, author, {
      type,
      subjectType: 'offer',
      subjectId: offer.id,
      verticalId: locked.verticalId,
      vacancyId: locked.vacancyId,
      candidateId: locked.candidateId,
      applicationId: locked.id,
      payload: { offerId: offer.id, versionNo: offer.versionNo, ...recipients },
    });
    await writeAudit(tx, author, {
      action: type,
      entityType: 'offer',
      entityId: offer.id,
      candidateId: locked.candidateId,
      details: {
        versionNo: offer.versionNo,
        fields:
          write.type === 'expired'
            ? ['status', 'expired_at']
            : ['status', 'superseded_at', 'superseded_cause'],
      },
    });
  }
}
