import { and, eq, isNull, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application, offer } from '../db/schema';
import { liveApplicationWhere } from './polygraph';

export async function lockApplicationForExpiry(
  db: DbExecutor,
  applicationId: string,
) {
  const [row] = await db
    .select({
      candidateId: application.candidateId,
      vacancyId: application.vacancyId,
      verticalId: application.verticalId,
      ownerId: application.ownerId,
      stage: application.stage,
    })
    .from(application)
    .where(
      and(
        eq(application.id, applicationId),
        isNull(application.deletedAt),
        liveApplicationWhere(),
      ),
    )
    .for('update', { skipLocked: true });
  return row ?? null;
}

export async function readOfferTerms(db: DbExecutor, offerId: string) {
  const [row] = await db
    .select({
      amountMinor: offer.salaryAmountMinor,
      currency: offer.salaryCurrency,
      grossNet: offer.grossNet,
      period: offer.payPeriod,
      startDate: offer.startDate,
      probationDays: offer.probationDays,
      additionalTerms: offer.additionalTerms,
    })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  return row?.amountMinor == null
    ? null
    : { ...row, amountMinor: row.amountMinor };
}

export async function bumpExpiredApplication(
  db: DbExecutor,
  applicationId: string,
  now: Date,
): Promise<void> {
  await db
    .update(application)
    .set({ version: sql`${application.version} + 1`, updatedAt: now })
    .where(eq(application.id, applicationId));
}
