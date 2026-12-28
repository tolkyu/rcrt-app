import { writeAudit } from '../audit';
import type { SystemContext } from '../context/request-context';
import { offerExpiry } from '../domain/offer/expiry';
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
} from '../repositories/offer-expiry';
import { addressees } from './shared/addressees';
import { lifecycleOf } from './shared/offer-lifecycle';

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
    if (!(await lockVacancyForTransition(tx, refs.vacancyId))) return false;
    const row = await lockApplicationForExpiry(tx, due.applicationId);
    if (
      !row ||
      row.candidateId !== refs.candidateId ||
      row.vacancyId !== refs.vacancyId
    )
      return false;
    const versions = await lockOfferVersions(tx, due.applicationId);
    const now = system.clock.now();
    const at: SystemContext = { ...system, db: tx, clock: { now: () => now } };
    const write = offerExpiry(
      versions.map((version) => ({
        ...lifecycleOf(version),
        versionNo: version.versionNo,
      })),
      due.id,
      row.stage,
      at.clock,
    );
    if (!write || !(await expireOffer(tx, due.id, now))) return false;
    const { versionNo } = versions[0]!;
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
      subjectId: due.id,
      verticalId: row.verticalId,
      vacancyId: row.vacancyId,
      candidateId: row.candidateId,
      applicationId: due.applicationId,
      payload: {
        offerId: due.id,
        versionNo,
        ...recipients,
      },
    });
    await writeAudit(tx, at, {
      action: 'offer.expired',
      entityType: 'offer',
      entityId: due.id,
      candidateId: row.candidateId,
      details: {
        applicationId: due.applicationId,
        versionNo,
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
