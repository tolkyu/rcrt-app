import type { SystemContext } from '../context/request-context';
import {
  lockCandidateRow,
  lockVacancyForTransition,
} from '../repositories/application';
import { findApplicationRefs } from '../repositories/application-transition';
import { lockApplicationForBonus } from '../repositories/bonus-earn';
import { liveApplicationWhere } from '../repositories/polygraph';
import { syncBonusParts } from './shared/sync-bonus-parts';

export async function earnDueBonus(
  system: SystemContext,
  applicationId: string,
): Promise<boolean> {
  return system.db.transaction(async (tx) => {
    const refs = await findApplicationRefs(
      tx,
      liveApplicationWhere(),
      applicationId,
    );
    if (!refs || !(await lockCandidateRow(tx, refs.candidateId))) return false;
    if (!(await lockVacancyForTransition(tx, refs.vacancyId))) return false;
    const row = await lockApplicationForBonus(tx, applicationId);
    if (
      !row ||
      row.candidateId !== refs.candidateId ||
      row.vacancyId !== refs.vacancyId
    )
      return false;
    const now = system.clock.now();
    return syncBonusParts(
      tx,
      { ...system, db: tx, clock: { now: () => now } },
      applicationId,
    );
  });
}
