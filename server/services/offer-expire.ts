import { writeAudit } from '../audit';
import type { SystemContext } from '../context/request-context';
import { offerPlan } from '../domain/offer/plan';
import { appendEvent, emitChange } from '../events';
import {
  lockCandidateRow,
  lockVacancyForTransition,
} from '../repositories/application';
import { findApplicationRefs } from '../repositories/application-transition';
import { headHrOfVertical } from '../repositories/event-addressees';
import { expireOffer, lockOfferVersions } from '../repositories/offer';
import { liveApplicationWhere } from '../repositories/polygraph';
import {
  bumpExpiredApplication,
  lockApplicationForExpiry,
  readOfferTerms,
} from '../repositories/offer-expiry';
import { addressees } from './shared/addressees';

export async function expireDueOffer(
  system: SystemContext,
  due: { readonly id: string; readonly applicationId: string },
): Promise<boolean> {
  return system.db.transaction(async (tx) => {
    const refs = await findApplicationRefs(
      tx,
      liveApplicationWhere(),
      due.applicationId,
    );
    if (!refs || !(await lockCandidateRow(tx, refs.candidateId))) return false;
    const vacancy = await lockVacancyForTransition(tx, refs.vacancyId);
    if (!vacancy) return false;
    const row = await lockApplicationForExpiry(tx, due.applicationId);
    if (
      !row ||
      row.candidateId !== refs.candidateId ||
      row.vacancyId !== refs.vacancyId
    )
      return false;
    const [latest] = await lockOfferVersions(tx, due.applicationId);
    if (!latest) return false;
    const terms = await readOfferTerms(tx, latest.id);
    if (!terms) return false;
    const { letterDate, validThrough, validUntil, sentAt } = latest;
    const now = system.clock.now();
    const at: SystemContext = { ...system, db: tx, clock: { now: () => now } };
    const plan = offerPlan(
      [
        {
          id: latest.id,
          versionNo: latest.versionNo,
          status: latest.status,
          terms,
          term:
            letterDate && validThrough && validUntil
              ? { letterDate, validThrough, validUntil }
              : null,
          sentAt,
        },
      ],
      { type: 'expire', offerId: due.id },
      {
        stage: row.stage,
        vacancyStatus: vacancy.status,
        vacancyDeleted: vacancy.deleted,
        verticalHasHeadHr: false,
      },
      at.clock,
    );
    if (!plan.ok || !(await expireOffer(tx, latest.id, now))) return false;
    await bumpExpiredApplication(tx, due.applicationId, now);
    const recipients = await addressees(tx, {
      verticalId: row.verticalId,
      actorId: null,
      userIds: [row.ownerId],
      among: headHrOfVertical(tx, row.verticalId, row.ownerId),
    });
    await appendEvent(tx, at, {
      type: 'offer.expired',
      subjectType: 'offer',
      subjectId: latest.id,
      verticalId: row.verticalId,
      vacancyId: row.vacancyId,
      candidateId: row.candidateId,
      applicationId: due.applicationId,
      payload: {
        offerId: latest.id,
        versionNo: latest.versionNo,
        ...recipients,
      },
    });
    await writeAudit(tx, at, {
      action: 'offer.expired',
      entityType: 'offer',
      entityId: latest.id,
      candidateId: row.candidateId,
      details: {
        applicationId: due.applicationId,
        versionNo: latest.versionNo,
      },
    });
    await emitChange(tx, at, {
      entityType: 'application',
      entityId: due.applicationId,
      kind: 'offer_changed',
      topic: { verticalId: row.verticalId },
    });
    return true;
  });
}
