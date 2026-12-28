import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application, fileObject, offer } from '../db/schema';

export async function readOfferVersions(
  db: DbExecutor,
  applicationId: string,
  read: SQL,
  restricted: SQL,
) {
  const protection = sql<boolean>`coalesce(${restricted}, false)`;
  const visible = sql`(${protection} or ${offer.sentAt} is not null)`;
  const shown = <T>(value: SQL) =>
    sql<T | null>`case when ${visible} then ${value} end`;
  const rows = await db
    .select({
      applicationVersion: application.version,
      restricted: protection,
      version: {
        id: offer.id,
        versionNo: offer.versionNo,
        status: offer.status,
        supersededCause: offer.supersededCause,
        amountMinor: shown<string>(sql`${offer.salaryAmountMinor}::text`),
        currency: shown<NonNullable<typeof offer.$inferSelect.salaryCurrency>>(
          sql`${offer.salaryCurrency}`,
        ),
        grossNet: shown<typeof offer.$inferSelect.grossNet>(
          sql`${offer.grossNet}`,
        ),
        period: shown<typeof offer.$inferSelect.payPeriod>(
          sql`${offer.payPeriod}`,
        ),
        startDate: shown<string>(sql`${offer.startDate}::text`),
        probationDays: shown<number>(sql`${offer.probationDays}`),
        additionalTerms: shown<string>(sql`${offer.additionalTerms}`),
        letterDate: shown<string>(sql`${offer.letterDate}::text`),
        validThrough: shown<string>(sql`${offer.validThrough}::text`),
        validUntil:
          sql<Date | null>`case when ${visible} then ${offer.validUntil} end`.mapWith(
            offer.validUntil,
          ),
        signerName: shown<string>(sql`${offer.signerName}`),
        sentAt: offer.sentAt,
        confirmedStartDate: offer.confirmedStartDate,
        declineReasonCode: offer.declineReasonCode,
        declineComment: sql<
          string | null
        >`case when ${protection} then ${offer.declineComment} end`,
      },
    })
    .from(application)
    .leftJoin(offer, eq(offer.applicationId, application.id))
    .where(and(eq(application.id, applicationId), read))
    .orderBy(desc(offer.versionNo));
  const [first] = rows;
  if (!first) return null;
  const versions = rows.flatMap(({ version }) => {
    if (version?.id == null) return [];
    const { id, versionNo, status } = version;
    return status === 'DRAFT' && !first.restricted
      ? []
      : [{ ...version, id, versionNo: versionNo!, status: status! }];
  });
  return {
    applicationVersion: first.applicationVersion,
    preparing: first.version?.status === 'DRAFT' && !first.restricted,
    versions,
  };
}

export type OfferVersionRead = NonNullable<
  Awaited<ReturnType<typeof readOfferVersions>>
>['versions'][number];

export async function findOfferLetterFile(
  db: DbExecutor,
  applicationId: string,
  offerId: string,
  read: SQL,
  restricted: SQL,
) {
  const [row] = await db
    .select({
      versionNo: offer.versionNo,
      fileId: fileObject.id,
      storageKey: fileObject.storageKey,
    })
    .from(application)
    .innerJoin(offer, eq(offer.applicationId, application.id))
    .innerJoin(fileObject, eq(fileObject.id, offer.letterFileId))
    .where(
      and(
        eq(application.id, applicationId),
        eq(offer.id, offerId),
        eq(fileObject.status, 'READY'),
        read,
        restricted,
      ),
    )
    .limit(1);
  return row ?? null;
}
