import { and, asc, desc, eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import { fileStorageKey } from '../../lib/file-content';
import type { DbExecutor } from '../db';
import {
  appSetting,
  appUser,
  application,
  candidate,
  fileObject,
  offer,
  userRole,
  vacancy,
  vertical,
} from '../db/schema';

export async function findOfferLetterSubject(
  db: DbExecutor,
  applicationId: string,
  read: SQL,
  write?: SQL,
) {
  const [row] = await db
    .select({
      stage: application.stage,
      version: application.version,
      verticalId: application.verticalId,
      candidateId: application.candidateId,
      canWrite: sql<boolean>`coalesce(${write ?? sql`false`}, false)`,
      vacancyStatus: vacancy.status,
      candidateName: sql<string>`${candidate.fullName}`,
      position: vacancy.title,
      vertical: vertical.name,
      validityDays: appSetting.offerValidityDays,
      offer: {
        id: offer.id,
        versionNo: offer.versionNo,
        status: offer.status,
        amountMinor: offer.salaryAmountMinor,
        currency: offer.salaryCurrency,
        grossNet: offer.grossNet,
        period: offer.payPeriod,
        startDate: offer.startDate,
        probationDays: offer.probationDays,
        additionalTerms: offer.additionalTerms,
        letterDate: offer.letterDate,
        validThrough: offer.validThrough,
        validUntil: offer.validUntil,
        sentAt: offer.sentAt,
      },
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .innerJoin(vertical, eq(vertical.id, application.verticalId))
    .innerJoin(appSetting, eq(appSetting.id, 1))
    .leftJoin(offer, eq(offer.applicationId, application.id))
    .where(and(eq(application.id, applicationId), read))
    .orderBy(desc(offer.versionNo))
    .limit(1);
  return row ?? null;
}

export function listOfferSigners(db: DbExecutor, verticalId: string) {
  return db
    .selectDistinct({
      id: appUser.id,
      fullName: sql<string>`${appUser.fullName}`,
    })
    .from(userRole)
    .innerJoin(appUser, eq(appUser.id, userRole.userId))
    .where(
      and(
        eq(userRole.role, 'HEAD_HR'),
        eq(userRole.verticalId, verticalId),
        eq(appUser.isActive, true),
        isNotNull(appUser.activatedAt),
      ),
    )
    .orderBy(asc(sql`${appUser.fullName}`), asc(appUser.id));
}

export async function insertPendingOfferFile(
  db: DbExecutor,
  row: {
    readonly id: string;
    readonly verticalId: string;
    readonly offerId: string;
    readonly filename: string;
    readonly size: number;
    readonly uploadedBy: string;
    readonly now: Date;
  },
) {
  const storageKey = fileStorageKey(row.verticalId, row.id);
  await db.insert(fileObject).values({
    id: row.id,
    bucket: 'offer',
    storageKey,
    verticalId: row.verticalId,
    ownerType: 'offer',
    ownerId: row.offerId,
    originalFilename: row.filename,
    mimeType: 'application/pdf',
    sizeBytes: BigInt(row.size),
    uploadedBy: row.uploadedBy,
    createdAt: row.now,
  });
  return storageKey;
}
