import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import {
  acceptOffer,
  copyLatestOfferVersion,
  declineOffer,
  expireOffer,
  findDraftTerms,
  insertOfferVersion,
  listDueOffers,
  lockOfferVersions,
  markOfferSent,
  setOfferLetter,
  supersedeOffers,
  updateOfferDraft,
  type OfferTermsValues,
} from '../../server/repositories/offer';
import {
  findOfferLetterFile,
  readOfferVersions,
} from '../../server/repositories/offer-read';
import {
  findActiveOfferTemplate,
  insertOfferTemplate,
  updateOfferTemplate,
} from '../../server/repositories/offer-template';
import { offerFixtures } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let orm: ReturnType<typeof drizzle<typeof schema>>;
let fix: Awaited<ReturnType<typeof offerFixtures>>;
let closed: Parameters<typeof supersedeOffers>[2];
beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  fix = await offerFixtures(db.admin);
  orm = drizzle(db.runtime, { schema });
  closed = { cause: 'CLOSED', by: fix.userId, comment: null };
}, 120_000);
beforeEach(() => fix.reset());
afterAll(() => db.drop());

const yes = sql`true`;
const no = sql`false`;
const now = new Date('2026-11-20T10:00:00Z');
const until = new Date('2026-11-25T22:00:00Z');
const later = new Date('2026-11-26T00:00:00Z');
const values: OfferTermsValues = {
  salaryAmountMinor: 9_007_199_254_740_993n,
  salaryCurrency: 'USD',
  grossNet: 'NET',
  payPeriod: 'MONTH',
  startDate: '2026-12-01',
  probationDays: 60,
  additionalTerms: 'Ноутбук',
};
const letter = () => ({
  letterFileId: fix.fileId,
  templateId: fix.letter.template_id,
  templateVersion: 1,
  signerId: fix.userId,
  signerName: 'Олена Тестова',
  preparedBy: fix.userId,
  preparedAt: now,
  letterDate: '2026-11-20',
  validityDays: 5,
  validThrough: '2026-11-25',
  validUntil: until,
});

async function draft() {
  const applicationId = await fix.nextApplication();
  const { id } = await insertOfferVersion(
    orm,
    { applicationId, createdBy: fix.userId, now },
    values,
  );
  return { applicationId, id };
}
async function sent() {
  const offer = await draft();
  await setOfferLetter(orm, offer.id, letter(), now);
  await markOfferSent(orm, offer.id, fix.userId, now);
  return offer;
}
const read = async (applicationId: string, restricted = yes) =>
  (await readOfferVersions(orm, applicationId, yes, restricted, yes))!;

describe('offer write repositories [OFFER-01..05]', () => {
  it('numbers versions and copies the latest terms inside the database', async () => {
    const { applicationId, id } = await draft();
    expect(await supersedeOffers(orm, [id], closed, now)).toBe(1);
    expect(await supersedeOffers(orm, [id], closed, now)).toBe(0);
    const copy = await copyLatestOfferVersion(orm, {
      applicationId,
      createdBy: fix.userId,
      now,
    });
    expect(copy.versionNo).toBe(2);
    expect(
      await findDraftTerms(orm, applicationId, copy.id, yes),
    ).toStrictEqual(values);
  });

  it('gives draft terms only to a restricted reader of the same application', async () => {
    const { applicationId, id } = await draft();
    expect(await findDraftTerms(orm, applicationId, id, no)).toBeNull();
    expect(
      await findDraftTerms(orm, await fix.nextApplication(), id, yes),
    ).toBeNull();
    await setOfferLetter(orm, id, letter(), now);
    await markOfferSent(orm, id, fix.userId, now);
    expect(await findDraftTerms(orm, applicationId, id, yes)).toBeNull();
  });

  it('locks the versions without salary', async () => {
    const { applicationId, id } = await draft();
    const rows = await orm.transaction((tx) =>
      lockOfferVersions(tx, applicationId),
    );
    expect(rows).toMatchObject([{ id, versionNo: 1, status: 'DRAFT' }]);
    expect(Object.keys(rows[0]!).join()).not.toMatch(/salary|additional/i);
  });

  it('removes the formed letter on a draft edit and leaves a sent version alone', async () => {
    const { applicationId, id } = await draft();
    expect(await setOfferLetter(orm, id, letter(), now)).toBe(true);
    expect(await updateOfferDraft(orm, id, values, now)).toBe(true);
    expect((await read(applicationId)).versions[0]).toMatchObject({
      letterDate: null,
      signerName: null,
      validUntil: null,
    });
    await setOfferLetter(orm, id, letter(), now);
    expect(await markOfferSent(orm, id, fix.userId, now)).toBe(true);
    expect(await markOfferSent(orm, id, fix.userId, now)).toBe(false);
    expect(await updateOfferDraft(orm, id, values, now)).toBe(false);
    expect(await setOfferLetter(orm, id, letter(), now)).toBe(false);
  });

  it('records one outcome of a sent version', async () => {
    const answer = {
      answeredOn: '2026-11-21',
      outcomeRecordedBy: fix.userId,
    };
    const accepted = await sent();
    const accept = () =>
      acceptOffer(
        orm,
        accepted.id,
        { ...answer, confirmedStartDate: '2026-12-02' },
        now,
      );
    expect(await accept()).toBe(true);
    expect(await accept()).toBe(false);

    const declined = await sent();
    const decline = () =>
      declineOffer(
        orm,
        declined.id,
        {
          ...answer,
          declineReasonCode: 'OTHER',
          declineComment: 'Інша пропозиція',
        },
        now,
      );
    expect(await decline()).toBe(true);
    expect(await decline()).toBe(false);
    expect((await read(declined.applicationId)).versions[0]).toMatchObject({
      status: 'DECLINED',
      declineReasonCode: 'OTHER',
      declineComment: 'Інша пропозиція',
    });
    expect((await read(declined.applicationId, no)).versions[0]).toMatchObject({
      declineReasonCode: 'OTHER',
      declineComment: null,
    });
  });

  it('expires only a sent version with a past term', async () => {
    const { id } = await sent();
    expect(await expireOffer(orm, id, new Date(until.getTime() - 1))).toBe(
      false,
    );
    expect(await expireOffer(orm, id, until)).toBe(true);
    expect(await expireOffer(orm, id, later)).toBe(false);
  });

  it('pages due offers by term and id', async () => {
    const ids = [(await sent()).id, (await sent()).id, (await sent()).id];
    await draft();
    expect(await listDueOffers(orm, now, null, 10)).toEqual([]);
    const first = await listDueOffers(orm, until, null, 2);
    const last = first[1]!;
    const rest = await listDueOffers(
      orm,
      until,
      { validUntil: last.validUntil!, id: last.id },
      2,
    );
    expect([...first, ...rest].map((row) => row.id)).toEqual(ids.sort());
  });
});

describe('offer readers [OFFER-01, OFFER-05, ADR-029 §9]', () => {
  it('hides a draft and reports that it is being prepared', async () => {
    const { applicationId } = await draft();
    const full = await read(applicationId);
    expect(full.preparing).toBe(false);
    expect(full.versions[0]).toMatchObject({
      status: 'DRAFT',
      amountMinor: '9007199254740993',
      currency: 'USD',
      startDate: '2026-12-01',
      additionalTerms: 'Ноутбук',
    });
    const open = await read(applicationId, no);
    expect(open).toMatchObject({ preparing: true, versions: [] });
    expect(open.applicationVersion).toBe(full.applicationVersion);
  });

  it('never shows the terms of a version that was not sent', async () => {
    const { applicationId, id } = await draft();
    await setOfferLetter(orm, id, letter(), now);
    await supersedeOffers(orm, [id], closed, now);
    const [version] = (await read(applicationId, no)).versions;
    expect(version).toMatchObject({
      status: 'SUPERSEDED',
      amountMinor: null,
      currency: null,
      grossNet: null,
      period: null,
      startDate: null,
      probationDays: null,
      additionalTerms: null,
      letterDate: null,
      validThrough: null,
      validUntil: null,
      signerName: null,
    });
    expect(JSON.stringify(version)).not.toContain('9007199254740993');
    expect((await read(applicationId)).versions[0]!.amountMinor).toBe(
      '9007199254740993',
    );
  });

  it('shows the terms of a sent version under a new hidden draft', async () => {
    const { applicationId, id } = await sent();
    await supersedeOffers(orm, [id], { ...closed, cause: 'NEW_VERSION' }, now);
    await copyLatestOfferVersion(orm, {
      applicationId,
      createdBy: fix.userId,
      now,
    });
    const open = await read(applicationId, no);
    expect(open.preparing).toBe(true);
    expect(open.versions).toMatchObject([
      {
        versionNo: 1,
        amountMinor: '9007199254740993',
        letterDate: '2026-11-20',
        validThrough: '2026-11-25',
        validUntil: until,
        signerName: 'Олена Тестова',
      },
    ]);
  });

  it('returns no offer, or nothing out of scope', async () => {
    const applicationId = await fix.nextApplication();
    expect(await read(applicationId)).toMatchObject({
      preparing: false,
      versions: [],
    });
    expect(
      await readOfferVersions(orm, applicationId, no, yes, yes),
    ).toBeNull();
  });

  it('gives the letter file only with both rights', async () => {
    const { applicationId, id } = await sent();
    const find = (read = yes, restricted = yes) =>
      findOfferLetterFile(orm, applicationId, id, read, restricted);
    expect(await find()).toMatchObject({ versionNo: 1, fileId: fix.fileId });
    expect(await find(no, yes)).toBeNull();
    expect(await find(yes, no)).toBeNull();
    expect(
      await findOfferLetterFile(orm, await fix.nextApplication(), id, yes, yes),
    ).toBeNull();
  });
});

describe('offer template repository [OFFER-02]', () => {
  it('keeps one active template and saves with the version', async () => {
    const content = {
      body: { type: 'doc' },
      companyName: 'Тест',
      signerTitle: 'Керівник HR',
    };
    const input = { ...content, name: 'Основний', actorId: fix.userId, now };
    expect(await findActiveOfferTemplate(orm)).toBeNull();
    const created = (await insertOfferTemplate(orm, input))!;
    expect(await insertOfferTemplate(orm, input)).toBeNull();
    const save = (version: number) =>
      updateOfferTemplate(orm, created.id, version, {
        ...content,
        companyName: 'Нова назва',
        actorId: fix.userId,
        now,
      });
    expect(await save(1)).toMatchObject({ version: 2 });
    expect(await save(1)).toBeNull();
    expect(await findActiveOfferTemplate(orm)).toMatchObject({
      companyName: 'Нова назва',
      version: 2,
    });
  });
});
