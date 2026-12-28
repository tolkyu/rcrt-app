import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import * as schema from '../../server/db/schema';
import {
  acceptOffer,
  declineOffer,
  expireOffer,
  insertOfferVersion,
  markOfferSent,
  setOfferLetter,
  type OfferTermsValues,
} from '../../server/repositories/offer';
import type { DbExecutor } from '../../server/db';

export const OFFER_SECRETS = {
  amount: 987_654_321n,
  terms: 'СекретніУмови',
  declineComment: 'СекретнаВідповідь',
  closeComment: 'СекретнеЗакриття',
};

export const offerTerms: OfferTermsValues = {
  salaryAmountMinor: OFFER_SECRETS.amount,
  salaryCurrency: 'USD',
  grossNet: 'NET',
  payPeriod: 'MONTH',
  startDate: '2026-12-01',
  probationDays: 90,
  additionalTerms: OFFER_SECRETS.terms,
};

export const OFFER_STATES = [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
  'LAPSED',
] as const;
export type OfferState = (typeof OFFER_STATES)[number];

export interface OfferSeed {
  readonly applicationId: string;
  readonly verticalId: string;
  readonly userId: string;
  readonly now: Date;
}

export async function formLetter(
  db: DbExecutor,
  seed: OfferSeed,
  offerId: string,
  lapsed: boolean,
) {
  const [template] = await db
    .insert(schema.offerTemplate)
    .values({
      name: `Тестовий шаблон ${randomUUID()}`,
      body: { type: 'doc' },
      companyName: 'Тест',
      signerTitle: 'Керівник HR',
      isActive: false,
      createdBy: seed.userId,
      updatedBy: seed.userId,
    })
    .returning({ id: schema.offerTemplate.id });
  const fileId = randomUUID();
  await db.insert(schema.fileObject).values({
    id: fileId,
    bucket: 'offer',
    storageKey: `${seed.verticalId}/${fileId}`,
    verticalId: seed.verticalId,
    ownerType: 'offer',
    ownerId: offerId,
    mimeType: 'application/pdf',
    sizeBytes: 1n,
    status: 'READY',
    completedAt: seed.now,
  });
  await setOfferLetter(
    db,
    offerId,
    {
      letterFileId: fileId,
      templateId: template!.id,
      templateVersion: 1,
      signerId: seed.userId,
      signerName: 'Олена Тестова',
      preparedBy: seed.userId,
      preparedAt: seed.now,
      validityDays: 5,
      ...(lapsed
        ? {
            letterDate: '2026-11-10',
            validThrough: '2026-11-15',
            validUntil: new Date('2026-11-15T22:00:00Z'),
          }
        : {
            letterDate: '2026-11-16',
            validThrough: '2026-11-21',
            validUntil: new Date('2026-11-21T22:00:00Z'),
          }),
    },
    seed.now,
  );
}

export async function addOffer(
  db: DbExecutor,
  seed: OfferSeed,
  state: OfferState,
) {
  const { id } = await insertOfferVersion(
    db,
    {
      applicationId: seed.applicationId,
      createdBy: seed.userId,
      now: seed.now,
    },
    offerTerms,
  );
  if (state === 'DRAFT') return id;
  const lapsed = state === 'LAPSED' || state === 'EXPIRED';
  await formLetter(db, seed, id, lapsed);
  await markOfferSent(db, id, seed.userId, seed.now);
  if (state === 'EXPIRED') await expireOffer(db, id, seed.now);
  if (state === 'ACCEPTED')
    await acceptOffer(
      db,
      id,
      {
        answeredOn: '2026-11-16',
        confirmedStartDate: '2026-12-01',
        outcomeRecordedBy: seed.userId,
      },
      seed.now,
    );
  if (state === 'DECLINED')
    await declineOffer(
      db,
      id,
      {
        answeredOn: '2026-11-16',
        declineReasonCode: 'OTHER',
        declineComment: OFFER_SECRETS.declineComment,
        outcomeRecordedBy: seed.userId,
      },
      seed.now,
    );
  return id;
}

export const offersOf = (db: DbExecutor, applicationId: string) =>
  db
    .select()
    .from(schema.offer)
    .where(eq(schema.offer.applicationId, applicationId))
    .orderBy(asc(schema.offer.versionNo));

export const offerEventsOf = (db: DbExecutor, applicationId: string) =>
  db
    .select()
    .from(schema.entityEvent)
    .where(
      and(
        eq(schema.entityEvent.applicationId, applicationId),
        eq(schema.entityEvent.subjectType, 'offer'),
      ),
    )
    .orderBy(asc(schema.entityEvent.id));

export const offerAuditsOf = (db: DbExecutor, candidateId: string) =>
  db
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.candidateId, candidateId),
        eq(schema.auditLog.entityType, 'offer'),
      ),
    )
    .orderBy(asc(schema.auditLog.id));
