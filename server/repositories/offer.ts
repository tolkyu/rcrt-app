import {
  and,
  asc,
  desc,
  eq,
  inArray,
  lte,
  ne,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { OfferSupersededCause } from '../../lib/offer-options';
import type { DbExecutor } from '../db';
import { offer } from '../db/schema';

type OfferInsert = typeof offer.$inferInsert;

export type OfferTermsValues = Pick<
  OfferInsert,
  | 'salaryCurrency'
  | 'grossNet'
  | 'payPeriod'
  | 'startDate'
  | 'probationDays'
  | 'additionalTerms'
> & { readonly salaryAmountMinor: bigint };

export type OfferLetterValues = {
  [
    K in
      | 'letterFileId'
      | 'templateId'
      | 'templateVersion'
      | 'signerId'
      | 'signerName'
      | 'preparedBy'
      | 'preparedAt'
      | 'letterDate'
      | 'validityDays'
      | 'validThrough'
      | 'validUntil'
  ]: NonNullable<OfferInsert[K]>;
};

const noLetter = {
  letterFileId: null,
  templateId: null,
  templateVersion: null,
  signerId: null,
  signerName: null,
  preparedBy: null,
  preparedAt: null,
  letterDate: null,
  validityDays: null,
  validThrough: null,
  validUntil: null,
} satisfies Record<keyof OfferLetterValues, null>;

const lockedColumns = {
  id: offer.id,
  versionNo: offer.versionNo,
  status: offer.status,
  startDate: offer.startDate,
  probationDays: offer.probationDays,
  letterFileId: offer.letterFileId,
  letterDate: offer.letterDate,
  validThrough: offer.validThrough,
  validUntil: offer.validUntil,
  sentAt: offer.sentAt,
};

export const lockOfferVersions = (db: DbExecutor, applicationId: string) =>
  db
    .select(lockedColumns)
    .from(offer)
    .where(eq(offer.applicationId, applicationId))
    .orderBy(desc(offer.versionNo))
    .for('update');

export const lockOfferVersionsWithTerms = (
  db: DbExecutor,
  applicationId: string,
) =>
  db
    .select({
      ...lockedColumns,
      salaryAmountMinor: offer.salaryAmountMinor,
      salaryCurrency: offer.salaryCurrency,
      grossNet: offer.grossNet,
      payPeriod: offer.payPeriod,
      additionalTerms: offer.additionalTerms,
    })
    .from(offer)
    .where(eq(offer.applicationId, applicationId))
    .orderBy(desc(offer.versionNo))
    .for('update');

export type LockedOfferVersion = Awaited<
  ReturnType<typeof lockOfferVersions>
>[number];

export type LockedOfferTerms = Awaited<
  ReturnType<typeof lockOfferVersionsWithTerms>
>[number];

export async function findDraftTerms(
  db: DbExecutor,
  applicationId: string,
  offerId: string,
  restricted: SQL,
) {
  const [row] = await db
    .select({
      salaryAmountMinor: offer.salaryAmountMinor,
      salaryCurrency: offer.salaryCurrency,
      grossNet: offer.grossNet,
      payPeriod: offer.payPeriod,
      startDate: offer.startDate,
      probationDays: offer.probationDays,
      additionalTerms: offer.additionalTerms,
    })
    .from(offer)
    .where(
      and(
        eq(offer.id, offerId),
        eq(offer.applicationId, applicationId),
        eq(offer.status, 'DRAFT'),
        restricted,
      ),
    )
    .limit(1);
  return row ?? null;
}

const nextVersionNo = (applicationId: string) =>
  sql<number>`(select coalesce(max(${offer.versionNo}), 0) + 1 from ${offer} where ${offer.applicationId} = ${applicationId})`;

interface NewVersion {
  readonly applicationId: string;
  readonly createdBy: string;
  readonly now: Date;
}

export async function insertOfferVersion(
  db: DbExecutor,
  version: NewVersion,
  terms: OfferTermsValues,
) {
  const [inserted] = await db
    .insert(offer)
    .values({
      ...terms,
      applicationId: version.applicationId,
      versionNo: nextVersionNo(version.applicationId),
      createdBy: version.createdBy,
      createdAt: version.now,
      updatedAt: version.now,
    })
    .returning({ id: offer.id, versionNo: offer.versionNo });
  return inserted!;
}

export async function copyLatestOfferVersion(
  db: DbExecutor,
  version: NewVersion,
) {
  const latest = (column: SQL) =>
    sql`(select ${column} from ${offer} where ${offer.applicationId} = ${version.applicationId} order by ${offer.versionNo} desc limit 1)`;
  const [inserted] = await db
    .insert(offer)
    .values({
      applicationId: version.applicationId,
      versionNo: nextVersionNo(version.applicationId),
      createdBy: version.createdBy,
      createdAt: version.now,
      updatedAt: version.now,
      salaryAmountMinor: latest(sql`${offer.salaryAmountMinor}`),
      salaryCurrency: latest(sql`${offer.salaryCurrency}`),
      grossNet: latest(sql`${offer.grossNet}`),
      payPeriod: latest(sql`${offer.payPeriod}`),
      startDate: latest(sql`${offer.startDate}`),
      probationDays: latest(sql`${offer.probationDays}`),
      additionalTerms: latest(sql`${offer.additionalTerms}`),
    })
    .returning({ id: offer.id, versionNo: offer.versionNo });
  return inserted!;
}

async function updateFrom(
  db: DbExecutor,
  status: 'DRAFT' | 'SENT',
  id: string,
  values: Partial<OfferInsert>,
  now: Date,
  guard?: SQL,
): Promise<boolean> {
  const rows = await db
    .update(offer)
    .set({ ...values, updatedAt: now })
    .where(and(eq(offer.id, id), eq(offer.status, status), guard))
    .returning({ id: offer.id });
  return rows.length === 1;
}

export const updateOfferDraft = (
  db: DbExecutor,
  id: string,
  terms: OfferTermsValues,
  now: Date,
) => updateFrom(db, 'DRAFT', id, { ...terms, ...noLetter }, now);

export const setOfferLetter = (
  db: DbExecutor,
  id: string,
  letter: OfferLetterValues,
  now: Date,
) => updateFrom(db, 'DRAFT', id, letter, now);

export const markOfferSent = (
  db: DbExecutor,
  id: string,
  sentBy: string,
  now: Date,
) => updateFrom(db, 'DRAFT', id, { status: 'SENT', sentBy, sentAt: now }, now);

export const acceptOffer = (
  db: DbExecutor,
  id: string,
  values: {
    readonly answeredOn: string;
    readonly confirmedStartDate: string;
    readonly outcomeRecordedBy: string;
  },
  now: Date,
) =>
  updateFrom(
    db,
    'SENT',
    id,
    { ...values, status: 'ACCEPTED', acceptedAt: now },
    now,
  );

export const declineOffer = (
  db: DbExecutor,
  id: string,
  values: {
    readonly answeredOn: string;
    readonly declineReasonCode: string;
    readonly declineComment: string | null;
    readonly outcomeRecordedBy: string;
  },
  now: Date,
) =>
  updateFrom(
    db,
    'SENT',
    id,
    { ...values, status: 'DECLINED', declinedAt: now },
    now,
  );

export const expireOffer = (db: DbExecutor, id: string, now: Date) =>
  updateFrom(
    db,
    'SENT',
    id,
    { status: 'EXPIRED', expiredAt: now },
    now,
    lte(offer.validUntil, now),
  );

export async function supersedeOffers(
  db: DbExecutor,
  ids: readonly string[],
  values: {
    readonly cause: OfferSupersededCause;
    readonly by: string;
    readonly comment: string | null;
  },
  now: Date,
): Promise<number> {
  const rows = await db
    .update(offer)
    .set({
      status: 'SUPERSEDED',
      supersededAt: now,
      supersededBy: values.by,
      supersededCause: values.cause,
      supersededComment: values.comment,
      updatedAt: now,
    })
    .where(and(inArray(offer.id, [...ids]), ne(offer.status, 'SUPERSEDED')))
    .returning({ id: offer.id });
  return rows.length;
}

export function listDueOffers(
  db: DbExecutor,
  now: Date,
  after: { readonly validUntil: Date; readonly id: string } | null,
  limit: number,
) {
  return db
    .select({
      id: offer.id,
      applicationId: offer.applicationId,
      validUntil: offer.validUntil,
    })
    .from(offer)
    .where(
      and(
        eq(offer.status, 'SENT'),
        lte(offer.validUntil, now),
        after
          ? sql`(${offer.validUntil}, ${offer.id}) > (${after.validUntil.toISOString()}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(asc(offer.validUntil), asc(offer.id))
    .limit(limit);
}
