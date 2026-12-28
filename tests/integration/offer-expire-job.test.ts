import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import {
  OFFER_EXPIRE_JOB,
  runOfferExpire,
} from '../../server/jobs/offer-expire';
import { CRON_SLOT_MS, cronSlotKey } from '../../server/jobs/run-job';
import {
  acceptOffer,
  insertOfferVersion,
  markOfferSent,
  setOfferLetter,
  supersedeOffers,
  type OfferTermsValues,
} from '../../server/repositories/offer';
import { rewound } from '../support/rewound';
import { offerFixtures } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const SALARY = 7_654_321n;
const UNTIL = new Date('2026-11-25T22:00:00.000Z');
const SENT_AT = new Date('2026-11-20T10:00:00.000Z');
const terms: OfferTermsValues = {
  salaryAmountMinor: SALARY,
  salaryCurrency: 'USD',
  grossNet: 'NET',
  payPeriod: 'MONTH',
  startDate: '2026-12-01',
  probationDays: 60,
  additionalTerms: 'Ноутбук',
};

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let orm: ReturnType<typeof drizzle<typeof schema>>;
let fix: Awaited<ReturnType<typeof offerFixtures>>;
let applicationIds: string[];
let used = 0;
let runs = 0;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  fix = await offerFixtures(db.admin);
  orm = drizzle(db.runtime, { schema });
  await db.admin`update app.app_user set activated_at = now()`;
}, 120_000);
beforeEach(async () => {
  await fix.reset();
  await db.admin`delete from app.change_feed`;
  used = 0;
  applicationIds = (
    await db.admin`select a.id from app.application a
      join app.candidate c on c.id = a.candidate_id
      join app.vacancy v on v.id = a.vacancy_id
      where a.deleted_at is null and c.deleted_at is null and c.merged_into_id is null
        and c.purged_at is null and v.deleted_at is null and a.handover_at is null
        and a.stage not in ('REJECTED', 'WITHDRAWN')
      order by a.id`
  ).map((row) => row.id as string);
});
afterAll(() => db.drop());

const nextSlot = (from: Date = UNTIL) =>
  new Date(from.getTime() + ++runs * CRON_SLOT_MS);
const clockAt = (value: Date) => ({ now: () => new Date(value) });
const run = (now: Date = nextSlot(), batch?: number) =>
  runOfferExpire(orm, clockAt(now), batch);

async function sentOffer(validUntil: Date = UNTIL) {
  const applicationId = applicationIds[used++]!;
  await rewound(
    db.admin,
    (tx) => tx`update app.application
    set stage = 'OFFER', max_stage_reached = 7, tl_decision = 'ACCEPTED',
      closed_at = null, closed_by = null, closed_reason_code = null,
      closed_from_stage = null, handover_due_at = null
    where id = ${applicationId}`,
  );
  const { id } = await insertOfferVersion(
    orm,
    { applicationId, createdBy: fix.userId, now: SENT_AT },
    terms,
  );
  await setOfferLetter(
    orm,
    id,
    {
      letterFileId: fix.fileId,
      templateId: fix.letter.template_id,
      templateVersion: 1,
      signerId: fix.userId,
      signerName: 'Олена Тестова',
      preparedBy: fix.userId,
      preparedAt: SENT_AT,
      letterDate: '2026-11-20',
      validityDays: 5,
      validThrough: '2026-11-25',
      validUntil,
    },
    SENT_AT,
  );
  await markOfferSent(orm, id, fix.userId, SENT_AT);
  return { id, applicationId };
}

const state = async (offer: { id: string; applicationId: string }) => {
  const [row] = await db.admin`select o.status, o.expired_at, a.version, a.stage
    from app.offer o join app.application a on a.id = o.application_id
    where o.id = ${offer.id}`;
  return {
    status: row!.status as string,
    expiredAt: row!.expired_at ? new Date(row!.expired_at as string) : null,
    version: row!.version as number,
    stage: row!.stage as string,
  };
};

const traces = async (offer: { id: string; applicationId: string }) => ({
  events:
    await db.admin`select actor_id, actor_kind, payload, vertical_id, candidate_id
    from app.entity_event where type = 'offer.expired' and subject_id = ${offer.id} order by id`,
  audit:
    await db.admin`select actor_id, actor_kind, candidate_id, before, after, details
    from app.audit_log where action = 'offer.expired' and entity_id = ${offer.id} order by id`,
  changes: await db.admin`select kind from app.change_feed
    where entity_id = ${offer.applicationId} and kind = 'offer_changed'`,
});

const accept = (tx: Parameters<typeof acceptOffer>[0], id: string) =>
  acceptOffer(
    tx,
    id,
    {
      answeredOn: '2026-11-25',
      confirmedStartDate: '2026-12-01',
      outcomeRecordedBy: fix.userId,
    },
    new Date(UNTIL.getTime() - 1),
  );

const untouched = async (offer: { id: string; applicationId: string }) => {
  const { events, audit, changes } = await traces(offer);
  expect([events.length, audit.length, changes.length]).toEqual([0, 0, 0]);
};

describe('cron job offer-expire [OFFER-03, D11, ADR-029 §12]', () => {
  it('expires at the exact end of the term and not one millisecond earlier', async () => {
    const offer = await sentOffer();
    const before = await state(offer);
    expect(await run(new Date(UNTIL.getTime() - 1))).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 0, skipped: 0, failed: 0 },
    });
    expect(await state(offer)).toEqual(before);
    await untouched(offer);

    expect(await run(UNTIL)).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 1, skipped: 0, failed: 0 },
    });
    expect(await state(offer)).toEqual({
      status: 'EXPIRED',
      expiredAt: UNTIL,
      version: before.version + 1,
      stage: 'OFFER',
    });
  });

  it('records the system event, audit and change without any salary', async () => {
    const offer = await sentOffer();
    const [owner] = await db.admin`select owner_id from app.application
      where id = ${offer.applicationId}`;
    await run();
    const { events, audit, changes } = await traces(offer);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor_id: null, actor_kind: 'SYSTEM' });
    const payload = events[0]!.payload as { recipientUserIds: string[] };
    expect(Object.keys(payload).sort()).toEqual([
      'offerId',
      'recipientUserIds',
      'v',
      'versionNo',
    ]);
    const [application] = await db.admin`select vertical_id from app.application
      where id = ${offer.applicationId}`;
    const heads = await db.admin`select user_id from app.user_role
      where role = 'HEAD_HR' and vertical_id = ${application!.vertical_id as string}`;
    const expected = new Set([
      owner!.owner_id as string,
      ...heads.map((row) => row.user_id as string),
    ]);
    expect(heads.length).toBeGreaterThan(0);
    expect(new Set(payload.recipientUserIds)).toEqual(expected);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor_id: null,
      actor_kind: 'SYSTEM',
      before: null,
      after: null,
      details: { versionNo: 1, fields: ['status', 'expired_at'] },
    });
    expect(changes).toHaveLength(1);
    const written = JSON.stringify([events, audit]);
    expect(written).not.toContain(String(SALARY));
    expect(written).not.toContain('USD');
    expect(written).not.toContain('Ноутбук');
  });

  it('leaves answered, superseded, closed, moved and deleted cases alone', async () => {
    const answered = await sentOffer();
    await accept(orm, answered.id);
    const superseded = await sentOffer();
    await supersedeOffers(
      orm,
      [superseded.id],
      { cause: 'NEW_VERSION', by: fix.userId, comment: null },
      SENT_AT,
    );
    const closed = await sentOffer();
    await db.admin`update app.application set stage = 'WITHDRAWN', closed_at = ${SENT_AT.toISOString()},
      closed_by = ${fix.userId}, closed_reason_code = 'OTHER', closed_from_stage = 'OFFER'
      where id = ${closed.applicationId}`;
    const moved = await sentOffer();
    await db.admin`update app.application set stage = 'POLYGRAPH' where id = ${moved.applicationId}`;
    const deletedApplication = await sentOffer();
    await db.admin`update app.application set deleted_at = now(), deleted_by = ${fix.userId},
      delete_reason = 'тест' where id = ${deletedApplication.applicationId}`;
    const deletedCandidate = await sentOffer();
    await db.admin`update app.candidate set deleted_at = now(), deleted_by = ${fix.userId},
      delete_reason = 'тест' where id = (select candidate_id from app.application
      where id = ${deletedCandidate.applicationId})`;
    const all = [
      answered,
      superseded,
      closed,
      moved,
      deletedApplication,
      deletedCandidate,
    ];
    const before = await Promise.all(all.map(state));

    expect(await run()).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 0, failed: 0 },
    });
    expect(await Promise.all(all.map(state))).toEqual(before);
    for (const offer of all) await untouched(offer);
  });

  it('leaves the offer of a deleted vacancy alone', async () => {
    const offer = await sentOffer();
    const before = await state(offer);
    const vacancy = db.admin`(select vacancy_id from app.application where id = ${offer.applicationId})`;
    await db.admin`update app.vacancy set deleted_at = now(), deleted_by = ${fix.userId},
      delete_reason = 'тест' where id = ${vacancy}`;
    try {
      expect(await run()).toMatchObject({ stats: { expired: 0, failed: 0 } });
      expect(await state(offer)).toEqual(before);
      await untouched(offer);
    } finally {
      await db.admin`update app.vacancy set deleted_at = null, deleted_by = null,
        delete_reason = null where id = ${vacancy}`;
    }
  });

  it('expires a sent offer while the vacancy is on hold', async () => {
    const offer = await sentOffer();
    const vacancy = db.admin`(select vacancy_id from app.application where id = ${offer.applicationId})`;
    await db.admin`update app.vacancy set status = 'ON_HOLD' where id = ${vacancy}`;
    try {
      expect(await run()).toMatchObject({ stats: { expired: 1, failed: 0 } });
      expect((await state(offer)).status).toBe('EXPIRED');
    } finally {
      await db.admin`update app.vacancy set status = 'OPEN' where id = ${vacancy}`;
    }
  });

  it('finds nothing on a second run and skips a repeated slot', async () => {
    const offer = await sentOffer();
    const now = nextSlot();
    expect(await run(now)).toMatchObject({ stats: { expired: 1 } });
    const after = await state(offer);
    expect(await run(now)).toEqual({ status: 'SKIPPED' });
    expect(await run()).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 0, skipped: 0, failed: 0 },
    });
    expect(await state(offer)).toEqual(after);
    expect((await traces(offer)).events).toHaveLength(1);
  });

  it('walks every batch with a keyset cursor, equal terms included', async () => {
    const offers = [];
    for (let index = 0; index < 5; index++) offers.push(await sentOffer());
    expect(await run(nextSlot(), 2)).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 5, failed: 0 },
    });
    for (const offer of offers)
      expect((await state(offer)).status).toBe('EXPIRED');
  });

  it('writes one event when two runs in different slots overlap', async () => {
    const offers = [];
    for (let index = 0; index < 6; index++) offers.push(await sentOffer());
    const results = await Promise.all([run(nextSlot(), 2), run(nextSlot(), 2)]);
    expect(results.every(({ status }) => status === 'SUCCEEDED')).toBe(true);
    for (const offer of offers)
      expect((await traces(offer)).events).toHaveLength(1);
  });

  it('waits for an accept that holds the candidate lock and then leaves it', async () => {
    const offer = await sentOffer();
    const before = await state(offer);
    let release: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const accepting = drizzle(db.admin, { schema }).transaction(async (tx) => {
      await tx.execute(
        `select c.id from app.candidate c join app.application a on a.candidate_id = c.id
          where a.id = '${offer.applicationId}' for no key update of c`,
      );
      expect(await accept(tx, offer.id)).toBe(true);
      locked();
      await holding;
    });
    await ready;
    let finished = false;
    const job = run().finally(() => {
      finished = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(finished).toBe(false);
    release();
    await accepting;
    expect(await job).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 0, skipped: 1, failed: 0 },
    });
    expect(await state(offer)).toEqual({ ...before, status: 'ACCEPTED' });
    await untouched(offer);
  });

  it('refuses a late accept after the job', async () => {
    const offer = await sentOffer();
    await run();
    expect(await accept(orm, offer.id)).toBe(false);
  });

  it('skips a locked application and takes it in the next slot', async () => {
    const held = await sentOffer();
    const free = await sentOffer();
    let release: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const session = db.admin.begin(async (tx) => {
      await tx`select id from app.application where id = ${held.applicationId} for update`;
      locked();
      await holding;
    });
    await ready;
    expect(await run()).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 1, skipped: 1 },
    });
    release();
    await session;
    expect((await state(free)).status).toBe('EXPIRED');
    expect((await state(held)).status).toBe('SENT');
    await run();
    expect((await state(held)).status).toBe('EXPIRED');
  });

  it('keeps going past a failing row and retries the slot', async () => {
    const bad = await sentOffer();
    const good = await sentOffer();
    const before = await state(bad);
    await db.admin`create or replace function app.fail_offer_probe() returns trigger language plpgsql as $$ begin raise exception 'probe'; end $$`;
    await db.admin.unsafe(
      `create trigger fail_offer_probe before insert on app.audit_log for each row when (new.entity_id = '${bad.id}') execute function app.fail_offer_probe()`,
    );
    const now = nextSlot();
    const jobRun = async () =>
      (
        await db.admin`select status, attempt, error_code from app.job_run
          where job_name = ${OFFER_EXPIRE_JOB} and run_key = ${cronSlotKey(now)}`
      )[0];
    try {
      expect(await run(now)).toMatchObject({
        status: 'FAILED',
        stats: { expired: 1, failed: 1 },
      });
      expect(await jobRun()).toMatchObject({ error_code: 'ROW_FAILURES' });
      expect(await state(bad)).toEqual(before);
      await untouched(bad);
      expect((await state(good)).status).toBe('EXPIRED');
    } finally {
      await db.admin`drop trigger fail_offer_probe on app.audit_log`;
    }
    expect(await run(now)).toMatchObject({
      status: 'SUCCEEDED',
      stats: { expired: 1 },
    });
    expect(await jobRun()).toMatchObject({ attempt: 2 });
  });
});
