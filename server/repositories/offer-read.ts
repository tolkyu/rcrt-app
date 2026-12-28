import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  fileObject,
  offer,
  userRole,
  vacancy,
} from '../db/schema';
import { utc } from './candidate-card-interview';
import { committedCountSql } from './routing-group';

const hasHeadHrSql = sql<boolean>`exists (select 1 from ${userRole} join ${appUser} on ${appUser.id} = ${userRole.userId} where ${userRole.role} = 'HEAD_HR' and ${userRole.verticalId} = ${application.verticalId} and ${appUser.isActive} and ${appUser.activatedAt} is not null)`;

export function cardOfferColumn(restricted: SQL) {
  return sql<
    string | null
  >`(select jsonb_build_object('status', o.status, 'validUntil', ${utc(sql`o.valid_until`)}, 'readsDrafts', coalesce(${restricted}, false))::text from ${offer} o where o.application_id = ${application.id} order by o.version_no desc limit 1)`;
}

export async function readOfferVersions(
  db: DbExecutor,
  applicationId: string,
  read: SQL,
  restricted: SQL,
  salaryRead: SQL,
) {
  const protection = sql<boolean>`coalesce(${restricted}, false)`;
  const visible = sql`(${protection} or ${offer.sentAt} is not null)`;
  const termsVisible = sql`(${protection} or (coalesce(${salaryRead}, false) and ${offer.sentAt} is not null))`;
  const shown = <T>(value: SQL) =>
    sql<T | null>`case when ${visible} then ${value} end`;
  const term = <T>(value: SQL) =>
    sql<T | null>`case when ${termsVisible} then ${value} end`;
  const rows = await db
    .select({
      applicationVersion: application.version,
      restricted: protection,
      application: {
        candidateId: application.candidateId,
        verticalId: application.verticalId,
        ownerId: application.ownerId,
        sourcerId: application.sourcerId,
        teamLeadId: application.teamLeadId,
        stage: application.stage,
        maxStageReached: application.maxStageReached,
        vacancyStatus: vacancy.status,
        probationDays: vacancy.probationDays,
        headcount: vacancy.headcount,
        minMinor: sql<string | null>`${vacancy.salaryMinMinor}::text`,
        maxMinor: sql<string | null>`${vacancy.salaryMaxMinor}::text`,
        currency: vacancy.salaryCurrency,
        committedCount: sql<
          number | null
        >`case when ${protection} then ${committedCountSql} end`,
        hasHeadHr: hasHeadHrSql,
      },
      version: {
        id: offer.id,
        versionNo: offer.versionNo,
        status: offer.status,
        supersededCause: offer.supersededCause,
        amountMinor: term<string>(sql`${offer.salaryAmountMinor}::text`),
        currency: term<NonNullable<typeof offer.$inferSelect.salaryCurrency>>(
          sql`${offer.salaryCurrency}`,
        ),
        grossNet: term<typeof offer.$inferSelect.grossNet>(
          sql`${offer.grossNet}`,
        ),
        period: term<typeof offer.$inferSelect.payPeriod>(
          sql`${offer.payPeriod}`,
        ),
        startDate: term<string>(sql`${offer.startDate}::text`),
        probationDays: term<number>(sql`${offer.probationDays}`),
        additionalTerms: term<string>(sql`${offer.additionalTerms}`),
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
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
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
    application: first.application,
    restricted: first.restricted,
    preparing: first.version?.status === 'DRAFT' && !first.restricted,
    versions,
  };
}

export type OfferApplicationRead = NonNullable<
  Awaited<ReturnType<typeof readOfferVersions>>
>['application'];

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
