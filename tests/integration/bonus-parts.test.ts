import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import { can } from '../../server/authz/can';
import { bonusPartScope, scopeWhere } from '../../server/authz/scopes';
import type { UserId, VerticalId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { searchEverywhere } from '../../server/services/global-search';
import { moveApplicationBack } from '../../server/services/application-move-back';
import { reassignApplicationOwners } from '../../server/services/application-reassign';
import { getApplicationProbation } from '../../server/services/probation-read';
import { undoApplicationClose } from '../../server/services/application-undo';
import { recordFirstDayNoShow } from '../../server/services/first-day-no-show';
import { createOfferVersion } from '../../server/services/offer-draft';
import { acceptOfferVersion } from '../../server/services/offer-outcome';
import {
  failProbation,
  passProbation,
} from '../../server/services/probation-close';
import { correctProbation } from '../../server/services/probation-correct';
import { confirmFirstDay } from '../../server/services/probation-first-day';
import { undoProbation } from '../../server/services/probation-undo';
import { syncBonusParts } from '../../server/services/shared/sync-bonus-parts';
import { addUser } from './comment-fixtures';
import { firstDayWorld, type FirstDayWorld } from './first-day-world';
import type { Actor } from './offer-write-world';

const day = (date: string) => Date.parse(`${date}T09:00:00Z`);
const START = '2026-08-03';
const DAY_20 = '2026-08-22';
const DAY_30 = '2026-09-01';
const DAY_31 = '2026-09-02';
const DAY_40 = '2026-09-11';
const DAY_45 = '2026-09-16';
const END = '2026-10-31';
const AFTER_END = '2026-11-09';

let w: FirstDayWorld;
let pool: ReturnType<typeof postgres>;
let other: string;
let admin: string;

beforeAll(async () => {
  w = await firstDayWorld();
  pool = postgres(w.db.source.DATABASE_URL, { max: 3, prepare: false });
  other = (await addUser(w.db, 'RECRUITER', w.app.verticalId, 'Інший')).id;
  admin = w.users.admin.id;
}, 300_000);
afterAll(async () => {
  await pool.end();
  await w.close();
});

beforeEach(async () => {
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from app.bonus_part where application_id = ${w.app.id}`;
  });
  await w.reset();
  await w.db.admin`delete from app.rate_limit_bucket`;
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update app.candidate set former_employee = false,
      former_employee_left_on = null where id = ${w.app.candidateId}`;
    await tx`update app.application set owner_id = ${w.users.owner.id},
      bonus_amount_minor = 100000, bonus_scheme = 'SPLIT_30_70',
      bonus_fixed_at = '2026-07-01T06:00:00Z' where id = ${w.app.id}`;
    await tx`update app.vacancy set team_lead_id = ${w.users.lead.id}
      where id = ${w.app.vacancyId}`;
  });
});

const run = () => drizzle(pool, { schema });
const at = (actor: Actor, date: string) => ({
  ...w.pooled(actor, day(date)),
});

async function accepted(startDate = START) {
  await w.seed('ACCEPTED');
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update app.offer set answered_on = '2026-07-20',
      confirmed_start_date = ${startDate} where application_id = ${w.app.id}`;
  });
  await run().transaction((tx) =>
    syncBonusParts(tx, at('hr', START), w.app.id),
  );
}

async function working(startDate = START, confirmedOn = START) {
  await accepted(startDate);
  await confirmFirstDay(
    at('hr', confirmedOn),
    w.app.id,
    { expectedVersion: 1, startDate },
    randomUUID(),
  );
}

const pass = (actor: Actor, date: string, version = 2, comment?: string) =>
  passProbation(
    at(actor, date),
    w.app.id,
    { expectedVersion: version, ...(comment ? { comment } : {}) },
    randomUUID(),
  );
const fail = (date: string, version = 2) =>
  failProbation(
    at('headHr', date),
    w.app.id,
    { expectedVersion: version, reasonCode: 'PROBATION_DISCIPLINE' },
    randomUUID(),
  );
const undo = (date: string) =>
  undoProbation(
    at('admin', date),
    w.app.id,
    { expectedVersion: 3, comment: 'Помилка' },
    randomUUID(),
  );

async function parts() {
  const rows = await w.db.admin<
    {
      kind: string;
      state: string;
      amount: string;
      expected: string;
      earned: string | null;
      recipient: string | null;
    }[]
  >`select kind, state, amount_minor::text as amount,
    expected_on::text as expected, earned_on::text as earned,
    recipient_id as recipient from app.bonus_part
    where application_id = ${w.app.id} order by kind`;
  return rows.map((row) => ({ ...row }));
}

const planned = (kind: string, amount: string, expected: string) => ({
  kind,
  state: 'PLANNED',
  amount,
  expected,
  earned: null,
  recipient: null,
});
const both = () => [
  planned('DAY_30', '30000', DAY_31),
  planned('PASS', '70000', END),
];
const states = async () => (await parts()).map((part) => part.state);

async function events() {
  const rows = await w.db.admin<
    { type: string; sensitivity: string; to: string[] }[]
  >`select type, sensitivity, payload->'recipientUserIds' as "to"
    from app.entity_event where application_id = ${w.app.id}
    and type like 'bonus.%' order by id`;
  return rows.map((row) => ({ ...row }));
}
const eventTypes = async () => (await events()).map((event) => event.type);

describe('offer paths [hook 3, STORY-BONUS-07-1 rows 1-5]', () => {
  it('has no parts before the acceptance and two expected parts after it', async () => {
    const offerId = await w.seedFormed();
    await w.db.admin`update app.offer set status = 'SENT',
      sent_by = ${w.users.headHr.id}, sent_at = prepared_at
      where id = ${offerId}`;
    expect(await parts()).toEqual([]);
    await acceptOfferVersion(
      w.pooled('hr'),
      w.app.id,
      { expectedVersion: 1, offerId, confirmedStartDate: '2026-12-03' },
      randomUUID(),
    );
    expect(await parts()).toEqual([
      planned('DAY_30', '30000', '2027-01-02'),
      planned('PASS', '70000', '2027-03-02'),
    ]);
    expect(await events()).toEqual([
      {
        type: 'bonus.parts_created',
        sensitivity: 'BONUS',
        to: [w.users.owner.id],
      },
    ]);
  });

  it('drops the expected parts when a new offer version replaces the accepted one', async () => {
    await accepted();
    expect(await parts()).toEqual(both());
    await createOfferVersion(
      w.pooled('headHr'),
      w.app.id,
      {
        expectedVersion: 1,
        comment: 'Нові умови',
        terms: {
          amountMinor: '250000',
          currency: 'USD',
          grossNet: 'NET',
          period: 'MONTH',
          startDate: '2026-12-01',
          probationDays: 90,
          additionalTerms: null,
        },
      },
      randomUUID(),
    );
    expect(await parts()).toEqual([]);
  });
});

describe('probation paths [hook 3, STORY-BONUS-07-1 rows 3, 6-16]', () => {
  it('follows the real start date on the first day', async () => {
    await accepted('2026-11-09');
    await confirmFirstDay(
      at('hr', START),
      w.app.id,
      { expectedVersion: 1, startDate: START },
      randomUUID(),
    );
    expect(await parts()).toEqual(both());
  });

  it('cancels both parts on a no-show', async () => {
    await accepted();
    await recordFirstDayNoShow(
      at('hr', START),
      w.app.id,
      { expectedVersion: 1 },
      randomUUID(),
    );
    expect(await states()).toEqual(['CANCELLED', 'CANCELLED']);
  });

  it.each([
    ['day 20', DAY_20, ['CANCELLED', 'CANCELLED']],
    ['day 30', DAY_30, ['CANCELLED', 'CANCELLED']],
    ['day 31', DAY_31, ['EARNED', 'CANCELLED']],
    ['day 45', DAY_45, ['EARNED', 'CANCELLED']],
  ])('settles a fail on %s', async (_label, date, expected) => {
    await working();
    await fail(date);
    expect(await states()).toEqual(expected);
    if (expected[0] === 'EARNED')
      expect((await parts())[0]).toMatchObject({
        earned: DAY_31,
        recipient: w.users.owner.id,
      });
  });

  it('earns both on a pass on day 31 and writes the events once', async () => {
    await working();
    await pass('lead', DAY_31);
    expect(await parts()).toMatchObject([
      { state: 'EARNED', earned: DAY_31, recipient: w.users.owner.id },
      { state: 'EARNED', earned: DAY_31, recipient: w.users.owner.id },
    ]);
    expect(await eventTypes()).toEqual([
      'bonus.parts_created',
      'bonus.earned',
      'bonus.earned',
    ]);
    const before = await w.db.admin`select updated_at from app.bonus_part
      where application_id = ${w.app.id} order by kind`;
    for (let again = 0; again < 2; again++)
      await run().transaction((tx) =>
        syncBonusParts(tx, at('hr', DAY_45), w.app.id),
      );
    expect(await eventTypes()).toHaveLength(3);
    expect(
      await w.db.admin`select updated_at from app.bonus_part
        where application_id = ${w.app.id} order by kind`,
    ).toEqual(before);
  });

  it('keeps both expected on an override pass before day 31', async () => {
    await working();
    await pass('admin', DAY_20, 2, 'Достроково');
    expect(await parts()).toEqual([
      planned('DAY_30', '30000', DAY_31),
      planned('PASS', '70000', DAY_31),
    ]);
  });

  it('restores cancelled parts on a fail undo and keeps the earned one', async () => {
    await working();
    await fail(DAY_45);
    await undo(DAY_45);
    expect(await parts()).toMatchObject([
      { state: 'EARNED', earned: DAY_31 },
      { state: 'PLANNED', recipient: null, expected: END },
    ]);
    expect((await eventTypes()).at(-1)).toBe('bonus.restored');
  });

  it('returns the unpaid last part to expected on a pass undo', async () => {
    await working();
    await pass('lead', DAY_45);
    await undo(DAY_45);
    expect(await parts()).toMatchObject([
      { state: 'EARNED', earned: DAY_31 },
      { state: 'PLANNED', earned: null, recipient: null },
    ]);
  });

  it('pays the owner of the earned day for a pass confirmed after a reassignment', async () => {
    await working();
    await reassign('2026-11-04', 2);
    await pass('lead', AFTER_END, 3);
    expect(await parts()).toMatchObject([
      { state: 'EARNED', earned: DAY_31, recipient: w.users.owner.id },
      { state: 'EARNED', earned: END, recipient: w.users.owner.id },
    ]);
  });

  it('pays the owner of the earned day for a first day saved late', async () => {
    await accepted();
    await reassign(DAY_40, 1);
    await confirmFirstDay(
      at('hr', DAY_45),
      w.app.id,
      { expectedVersion: 2, startDate: START },
      randomUUID(),
    );
    expect(await parts()).toMatchObject([
      { state: 'EARNED', earned: DAY_31, recipient: w.users.owner.id },
      { state: 'PLANNED', recipient: null },
    ]);
  });

  it('pays the owner of the earned day for an earlier start correction', async () => {
    await working();
    await reassign(DAY_30, 2);
    await correctProbation(
      at('admin', DAY_30),
      w.app.id,
      { expectedVersion: 3, startDate: '2026-07-27', comment: 'Помилка' },
      randomUUID(),
    );
    expect((await parts())[0]).toMatchObject({
      state: 'EARNED',
      earned: '2026-08-26',
      recipient: w.users.owner.id,
    });
  });

  it('pays the new owner for a pass repeated after an undo and a reassignment', async () => {
    await working();
    await pass('lead', DAY_45);
    await undo(DAY_45);
    await reassign(DAY_45, 4);
    await pass('lead', AFTER_END, 5);
    expect(await parts()).toMatchObject([
      { state: 'EARNED', recipient: w.users.owner.id },
      { state: 'EARNED', earned: END, recipient: other },
    ]);
  });

  it('keeps a paid last part through a pass undo and a fail', async () => {
    await working();
    await pass('lead', DAY_45);
    await w.db.admin`update app.bonus_part set state = 'PAID',
      payout_month = '2026-12-01', paid_at = now(),
      paid_by = ${w.users.finance.id} where application_id = ${w.app.id}
      and kind = 'PASS'`;
    await undo(DAY_45);
    await fail(DAY_45, 4);
    expect(await states()).toEqual(['EARNED', 'PAID']);
  });

  async function earlierProbation(status: string, endedOn: string) {
    const [other] = await w.db.admin<{ id: string }[]>`
      select id from app.application where id <> ${w.app.id}
      and candidate_id <> ${w.app.candidateId}
      and id not in (select application_id from app.probation) limit 1`;
    const closed = status !== 'ACTIVE';
    await w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.application set candidate_id = ${w.app.candidateId},
        created_at = '2025-01-01T09:00:00Z' where id = ${other!.id}`;
      await tx`insert into app.probation (application_id, start_date,
        probation_days, planned_end_date, status, actual_end_date,
        fail_reason_code, closed_at, closed_by, created_by)
        values (${other!.id}, ${endedOn}::date - 29, 30, ${endedOn},
        ${status}, ${closed ? endedOn : null},
        ${status === 'FAILED' ? 'PROBATION_DISCIPLINE' : null},
        ${closed ? new Date(day(endedOn)) : null},
        ${closed ? w.users.lead.id : null}, ${w.users.lead.id})`;
    });
    return other!.id;
  }
  const forget = (id: string) =>
    w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from app.probation where application_id = ${id}`;
    });

  it.each([
    ['PASSED', '2025-11-04', 0],
    ['FAILED', '2025-11-04', 0],
    ['PASSED', '2025-11-03', 2],
    ['ACTIVE', '2026-06-01', 2],
  ])(
    'treats an earlier %s probation that ended on %s as the former employee rule',
    async (status, endedOn, count) => {
      const other = await earlierProbation(status, endedOn);
      await accepted();
      expect(await parts()).toHaveLength(count);
      await forget(other);
    },
  );

  it('creates nothing for a former employee', async () => {
    await w.db.admin`update app.candidate set former_employee = true
      where id = ${w.app.candidateId}`;
    await working();
    await pass('lead', DAY_45);
    expect(await parts()).toEqual([]);
  });

  it('has one part for the full scheme from acceptance to pass', async () => {
    await w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.application set bonus_scheme = 'FULL'
        where id = ${w.app.id}`;
    });
    await working();
    expect(await parts()).toEqual([planned('PASS', '100000', END)]);
    await pass('lead', DAY_45);
    expect(await parts()).toMatchObject([
      { kind: 'PASS', state: 'EARNED', amount: '100000', earned: DAY_45 },
    ]);
  });

  it('leaks no bonus data into history, search or the change feed', async () => {
    await working();
    await pass('lead', DAY_45);
    const auth = w.as('admin');
    const q = await w.candidateName();
    const [history, found, feed] = await Promise.all([
      getCandidateHistory(auth, w.app.candidateId, { filter: 'all' }),
      searchEverywhere(auth, { q }),
      w.db.admin`select * from app.change_feed where entity_id = ${w.app.id}`,
    ]);
    expect((await eventTypes()).length).toBeGreaterThan(0);
    expect(history.items.length).toBeGreaterThan(0);
    for (const value of [history, found, feed])
      expect(JSON.stringify(value)).not.toMatch(/bonus|amountMinor/i);
  });

  it('moves the dates on an earlier start and earns the due first part', async () => {
    await working();
    await correctProbation(
      at('admin', DAY_30),
      w.app.id,
      { expectedVersion: 2, startDate: '2026-07-27', comment: 'Помилка' },
      randomUUID(),
    );
    expect(await parts()).toMatchObject([
      { state: 'EARNED', earned: '2026-08-26' },
      { state: 'PLANNED', expected: '2026-10-24' },
    ]);
  });
});

describe('transition paths [hook 4, STORY-BONUS-07-1 rows 4, 5, 13]', () => {
  const reject = () =>
    rejectApplication(
      at('head', START),
      w.app.id,
      { expectedVersion: 1, reasonCode: 'DUPLICATE' },
      randomUUID(),
    );

  it('cancels on a rejection and restores on its undo', async () => {
    await accepted();
    await reject();
    expect(await states()).toEqual(['CANCELLED', 'CANCELLED']);
    await undoApplicationClose(
      at('head', START),
      w.app.id,
      { expectedVersion: 2 },
      randomUUID(),
    );
    expect(await parts()).toEqual(both());
    expect(await eventTypes()).toEqual([
      'bonus.parts_created',
      'bonus.cancelled',
      'bonus.cancelled',
      'bonus.restored',
      'bonus.restored',
    ]);
  });

  it('cancels on a self-withdrawal', async () => {
    await accepted();
    await withdrawApplication(
      at('owner', START),
      w.app.id,
      { expectedVersion: 1 },
      randomUUID(),
    );
    expect(await states()).toEqual(['CANCELLED', 'CANCELLED']);
  });

  it('removes the expected parts on a move back to the polygraph', async () => {
    await accepted();
    await moveApplicationBack(
      at('headHr', START),
      w.app.id,
      { expectedVersion: 1, comment: 'Повернути' },
      randomUUID(),
    );
    expect(await parts()).toEqual([]);
  });
});

const reassignTo = (
  ownerId: string,
  date: string,
  version: number,
  actor: Actor = 'head',
) =>
  reassignApplicationOwners(
    at(actor, date),
    {
      items: [{ applicationId: w.app.id, expectedVersion: version, ownerId }],
      reason: 'Зміна відповідального',
    },
    randomUUID(),
  );

const reassign = (date: string, version: number) =>
  reassignApplicationOwners(
    at('head', date),
    {
      items: [
        {
          applicationId: w.app.id,
          expectedVersion: version,
          ownerId: other,
        },
      ],
      reason: 'Зміна відповідального',
    },
    randomUUID(),
  );
const ownerOf = async () => {
  const [row] = await w.db.admin<{ owner: string }[]>`select owner_id as owner
    from app.application where id = ${w.app.id}`;
  return row!.owner;
};

describe('own probation pass [owner decision 2026-12-29]', () => {
  const lead = () => w.users.lead.id;
  const ownedByLead = () =>
    w.db.admin`update app.application set owner_id = ${lead()}
      where id = ${w.app.id}`;
  const offered = async (actor: Actor) =>
    (await getApplicationProbation(at(actor, DAY_45), w.app.id)).actions.map(
      (item) => item.action,
    );
  const refused = { status: 403, code: 'SELF_BENEFIT_FORBIDDEN' };

  it('refuses the owner who also holds the Team Lead right and offers no action', async () => {
    await working();
    await ownedByLead();
    await expect(pass('lead', DAY_45)).rejects.toMatchObject(refused);
    await expect(pass('lead', DAY_20, 2, 'Достроково')).rejects.toMatchObject(
      refused,
    );
    expect(await offered('lead')).not.toContain('pass');
    expect(await offered('admin')).toContain('pass');
    await pass('admin', DAY_45, 2, 'Підтверджено');
    expect(await states()).toEqual(['EARNED', 'EARNED']);
  });

  it('allows the Team Lead once another person owns the application', async () => {
    await working();
    expect(await offered('lead')).toContain('pass');
    await pass('lead', DAY_45);
  });

  it('allows an Admin owner, who earns no bonus', async () => {
    await working();
    await w.db.admin`update app.application set owner_id = ${admin}
      where id = ${w.app.id}`;
    await pass('admin', DAY_45, 2, 'Підтверджено');
    expect(await states()).toEqual(['CANCELLED', 'CANCELLED']);
  });

  it('never lets a pass through for the person a reassignment makes the owner', async () => {
    await working();
    await w.db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${w.users.headHr.id}, 'RECRUITER', ${w.app.verticalId})`;
    try {
      const results = await Promise.allSettled([
        reassignTo(w.users.headHr.id, DAY_45, 2),
        pass('headHr', DAY_45, 2, 'Підтверджено'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const reassigned = results[0]!.status === 'fulfilled';
      expect(await ownerOf()).toBe(
        reassigned ? w.users.headHr.id : w.users.owner.id,
      );
      expect(await states()).toEqual([
        'EARNED',
        reassigned ? 'PLANNED' : 'EARNED',
      ]);
      expect(results[reassigned ? 1 : 0]).toMatchObject({
        status: 'rejected',
        reason: { status: 409, code: 'STALE_STATE' },
      });
      if (!reassigned) {
        await undo(DAY_45);
        await reassignTo(w.users.headHr.id, DAY_45, 4);
      }
      await expect(
        pass('headHr', DAY_45, reassigned ? 3 : 5),
      ).rejects.toMatchObject(refused);
    } finally {
      await w.db
        .admin`delete from app.user_role where user_id = ${w.users.headHr.id}
        and role = 'RECRUITER' and vertical_id = ${w.app.verticalId}`;
    }
  });
});

describe('owner reassign [hook 5, BONUS-04, D305]', () => {
  it('settles the due part for the old owner before the owner changes', async () => {
    await working();
    await reassign(DAY_40, 2);
    await pass('lead', AFTER_END, 3);
    expect(await parts()).toMatchObject([
      { state: 'EARNED', earned: DAY_31, recipient: w.users.owner.id },
      { state: 'EARNED', recipient: other },
    ]);
    expect(
      (await events()).filter((event) => event.type === 'bonus.earned'),
    ).toMatchObject([{ to: [w.users.owner.id] }, { to: [other] }]);
  });

  it('keeps a part lost under an Admin owner after a reassignment', async () => {
    await working();
    await w.db.admin`update app.application set owner_id = ${admin}
      where id = ${w.app.id}`;
    await reassign(DAY_45, 2);
    expect((await parts())[0]).toMatchObject({
      state: 'CANCELLED',
      recipient: admin,
    });
    await pass('lead', AFTER_END, 3);
    expect(await parts()).toMatchObject([
      { state: 'CANCELLED', recipient: admin },
      { state: 'EARNED', recipient: other },
    ]);
  });

  it('cancels the part of an Admin owner', async () => {
    await working();
    await w.db.admin`update app.application set owner_id = ${admin}
      where id = ${w.app.id}`;
    await pass('lead', DAY_45);
    expect(await states()).toEqual(['CANCELLED', 'CANCELLED']);
  });

  it('lets exactly one of a reassign and a pass win', async () => {
    await working();
    const results = await Promise.allSettled([
      reassign(DAY_45, 2),
      pass('lead', DAY_45),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const passed = results[1]!.status === 'fulfilled';
    expect(await ownerOf()).toBe(passed ? w.users.owner.id : other);
    expect(await parts()).toMatchObject([
      { state: 'EARNED', recipient: w.users.owner.id },
      passed
        ? { state: 'EARNED', recipient: w.users.owner.id }
        : { state: 'PLANNED', recipient: null },
    ]);
  });

  it('lets exactly one of a reassign and an offer accept win', async () => {
    const offerId = await w.seed('SENT');
    const results = await Promise.allSettled([
      reassign(START, 1),
      acceptOfferVersion(
        w.pooled('hr'),
        w.app.id,
        { expectedVersion: 1, offerId, confirmedStartDate: '2026-12-03' },
        randomUUID(),
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await parts()).toHaveLength(
      results[1]!.status === 'fulfilled' ? 2 : 0,
    );
  });
});

async function bonusQueries(action: () => Promise<unknown>, log: string[]) {
  log.length = 0;
  await action();
  return {
    facts: log.filter(
      (text) =>
        text.includes('"bonus_fixed_at"') && text.includes('"former_employee"'),
    ).length,
    parts: log.filter(
      (text) =>
        text.includes('"bonus_part"') && !text.includes('"former_employee"'),
    ).length,
  };
}

describe('queries per transition', () => {
  const log: string[] = [];
  const withdraw = () =>
    withdrawApplication(
      {
        ...at('owner', START),
        db: drizzle(pool, {
          schema,
          logger: { logQuery: (text) => void log.push(text) },
        }),
      },
      w.app.id,
      { expectedVersion: 1 },
      randomUUID(),
    );

  it('costs one facts query without terms', async () => {
    await w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.application set bonus_amount_minor = null,
        bonus_scheme = null where id = ${w.app.id}`;
    });
    expect(await bonusQueries(withdraw, log)).toEqual({ facts: 1, parts: 0 });
  });

  it('adds one parts query when there is nothing to write', async () => {
    expect(await bonusQueries(withdraw, log)).toEqual({ facts: 1, parts: 1 });
  });
});

describe('guards against direct SQL as app_rw [ADR-032 §3.3]', () => {
  const attack = (statement: string) => w.db.runtime.unsafe(statement);
  const mine = () => `where application_id = '${w.app.id}'`;
  const insert = (
    kind: string,
    state: string,
    amount: number,
    extra = '',
    values = '',
  ) =>
    attack(`insert into app.bonus_part (application_id, vertical_id, kind,
      amount_minor, state, expected_on${extra}) values ('${w.app.id}',
      '${w.app.verticalId}', '${kind}', ${amount}, '${state}', '${DAY_31}'${values})`);
  const refused = (message: string) => ({ message });

  it('refuses wrong inserts', async () => {
    await expect(insert('DAY_30', 'PLANNED', 30001)).rejects.toMatchObject(
      refused('BONUS_PART_AMOUNT'),
    );
    await expect(insert('PASS', 'PLANNED', 100000)).rejects.toMatchObject(
      refused('BONUS_PART_AMOUNT'),
    );
    await expect(insert('PASS', 'PAID', 70000)).rejects.toMatchObject(
      refused('BONUS_PART_STATE'),
    );
    await expect(insert('PASS', 'EARNED', 70000)).rejects.toMatchObject({
      constraint_name: 'bonus_part_earned_chk',
    });
    await expect(
      insert(
        'PASS',
        'PLANNED',
        70000,
        ', recipient_id',
        `, '${w.users.owner.id}'`,
      ),
    ).rejects.toMatchObject({ constraint_name: 'bonus_part_recipient_chk' });
  });

  it('keeps earned and paid rows frozen and the state machine closed', async () => {
    await working();
    await pass('lead', DAY_45);
    for (const [statement, message] of [
      [`delete from app.bonus_part ${mine()}`, 'BONUS_PART_IMMUTABLE'],
      [
        `update app.bonus_part set amount_minor = 1 ${mine()}`,
        'BONUS_PART_IMMUTABLE',
      ],
      [
        `update app.bonus_part set recipient_id = '${other}' ${mine()}`,
        'BONUS_PART_IMMUTABLE',
      ],
      [
        `update app.bonus_part set earned_on = '2026-01-01' ${mine()}`,
        'BONUS_PART_IMMUTABLE',
      ],
      [
        `update app.bonus_part set state = 'CANCELLED', earned_on = null, cancelled_at = now() ${mine()}`,
        'BONUS_PART_STATE',
      ],
      [
        `update app.bonus_part set state = 'PLANNED', earned_on = null, recipient_id = null ${mine()} and kind = 'DAY_30'`,
        'BONUS_PART_STATE',
      ],
      [
        `update app.bonus_part set state = 'PLANNED', earned_on = null, recipient_id = null ${mine()} and kind = 'PASS'`,
        'BONUS_PART_STATE',
      ],
    ] as const)
      await expect(attack(statement)).rejects.toMatchObject(refused(message));
    const paid = (month: string, by: string) =>
      attack(`update app.bonus_part set state = 'PAID', payout_month = '${month}',
        paid_at = now(), paid_by = '${by}' ${mine()} and kind = 'DAY_30'`);
    await expect(paid('2026-12-01', w.users.owner.id)).rejects.toMatchObject({
      constraint_name: 'bonus_part_payer_chk',
    });
    await expect(paid('2026-12-02', admin)).rejects.toMatchObject({
      constraint_name: 'bonus_part_payout_month_chk',
    });
    await paid('2026-12-01', w.users.finance.id);
    await expect(
      attack(`update app.bonus_part set state = 'PLANNED', earned_on = null,
        recipient_id = null, payout_month = null, paid_at = null, paid_by = null
        ${mine()} and kind = 'DAY_30'`),
    ).rejects.toMatchObject(refused('BONUS_PART_STATE'));
    await attack(`update app.bonus_part set state = 'EARNED', payout_month = null,
      paid_at = null, paid_by = null ${mine()} and kind = 'DAY_30'`);
    await expect(
      attack(`update app.bonus_part set application_id = application_id`),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('earning and terms guards against direct SQL [ADR-032 §3.3]', () => {
  const refused = (message: string) => ({ message });
  const earn = (earnedOn: string, recipient: string, kind = 'DAY_30') =>
    w.db.runtime.unsafe(`update app.bonus_part set state = 'EARNED',
      earned_on = '${earnedOn}', recipient_id = '${recipient}',
      recipient_is_admin = false, cancelled_at = null
      where application_id = '${w.app.id}' and kind = '${kind}'`);
  const reopen = (kind = 'DAY_30') =>
    w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.bonus_part set state = 'PLANNED', earned_on = null,
        recipient_id = null, recipient_is_admin = false, cancelled_at = null
        where application_id = ${w.app.id} and kind = ${kind}`;
    });

  it('needs a probation, a reached day and an owner who is not an Admin', async () => {
    await accepted();
    await expect(earn(DAY_31, w.users.owner.id)).rejects.toMatchObject(
      refused('BONUS_PART_EARNING'),
    );
    await w.reset();
    await working();
    for (const [day, user, kind] of [
      ['2099-01-01', w.users.owner.id, 'DAY_30'],
      [DAY_31, other, 'DAY_30'],
      [DAY_31, w.users.owner.id, 'PASS'],
    ] as const)
      await expect(earn(day, user, kind)).rejects.toMatchObject(
        refused('BONUS_PART_EARNING'),
      );
    await w.db.admin`update app.application set owner_id = ${admin}
      where id = ${w.app.id}`;
    await expect(earn(DAY_31, admin)).rejects.toMatchObject(
      refused('BONUS_PART_EARNING'),
    );
  });

  it('accepts only the actual day-31 earning date, including on insert', async () => {
    await working();
    for (const date of [DAY_30, DAY_40])
      await expect(earn(date, w.users.owner.id)).rejects.toMatchObject(
        refused('BONUS_PART_EARNING'),
      );
    await w.db.runtime`delete from app.bonus_part
      where application_id = ${w.app.id} and kind = 'DAY_30'`;
    const insert = (date: string) =>
      w.db.runtime`insert into app.bonus_part (application_id, vertical_id,
        kind, amount_minor, state, expected_on, earned_on, recipient_id)
        values (${w.app.id}, ${w.app.verticalId}, 'DAY_30', 30000,
          'EARNED', ${DAY_31}, ${date}, ${w.users.owner.id})`;
    await expect(insert(DAY_30)).rejects.toMatchObject(
      refused('BONUS_PART_EARNING'),
    );
    await insert(DAY_31);
    expect((await parts())[0]).toMatchObject({
      state: 'EARNED',
      earned: DAY_31,
    });
  });

  it('cannot earn day 31 after probation failed before that boundary', async () => {
    await working();
    await fail(DAY_20);
    await expect(earn(DAY_31, w.users.owner.id)).rejects.toMatchObject(
      refused('BONUS_PART_EARNING'),
    );
  });

  it('uses the Kyiv fixed date when terms were fixed after day 31', async () => {
    await working();
    await pass('admin', DAY_20, 2, 'Достроково');
    await w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.application set bonus_fixed_at = '2026-09-10T21:30:00Z'
        where id = ${w.app.id}`;
    });
    for (const kind of ['DAY_30', 'PASS']) {
      for (const date of [DAY_31, '2026-09-10', DAY_45])
        await expect(earn(date, w.users.owner.id, kind)).rejects.toMatchObject(
          refused('BONUS_PART_EARNING'),
        );
      await earn(DAY_40, w.users.owner.id, kind);
    }
    expect(await parts()).toMatchObject([
      { earned: DAY_40 },
      { earned: DAY_40 },
    ]);
  });

  it('earns an early override pass only on day 31', async () => {
    await working();
    await pass('admin', DAY_20, 2, 'Достроково');
    for (const date of [DAY_20, DAY_45])
      await expect(earn(date, w.users.owner.id, 'PASS')).rejects.toMatchObject(
        refused('BONUS_PART_EARNING'),
      );
    await earn(DAY_31, w.users.owner.id, 'PASS');
    expect((await parts())[1]).toMatchObject({
      state: 'EARNED',
      earned: DAY_31,
    });
  });

  it('earns a late pass only on its actual end', async () => {
    await working();
    await pass('lead', AFTER_END);
    await reopen('PASS');
    await expect(
      earn(AFTER_END, w.users.owner.id, 'PASS'),
    ).rejects.toMatchObject(refused('BONUS_PART_EARNING'));
    await earn(END, w.users.owner.id, 'PASS');
    expect((await parts())[1]).toMatchObject({ state: 'EARNED', earned: END });
  });

  it('selects the owner on the earned day from the complete reassignment history', async () => {
    await working();
    await reassign(DAY_20, 2);
    await reassignTo(w.users.head.id, DAY_30, 3, 'admin');
    await reassignTo(other, DAY_40, 4, 'admin');
    await reopen();
    for (const user of [w.users.owner.id, other])
      await expect(earn(DAY_31, user)).rejects.toMatchObject(
        refused('BONUS_PART_EARNING'),
      );
    await earn(DAY_31, w.users.head.id);
    expect((await parts())[0]).toMatchObject({ recipient: w.users.head.id });
  });

  it('uses Kyiv days and excludes reassignments on the earning day itself', async () => {
    await working();
    for (const [instant, ownerId, version] of [
      ['2026-09-01T21:30:00Z', other, 2],
      ['2026-09-02T21:30:00Z', w.users.head.id, 3],
    ] satisfies [string, string, number][]) {
      await reassignApplicationOwners(
        { ...at('admin', DAY_31), clock: { now: () => new Date(instant) } },
        {
          items: [
            { applicationId: w.app.id, expectedVersion: version, ownerId },
          ],
          reason: 'Зміна власника',
        },
        randomUUID(),
      );
    }
    await reopen();
    for (const user of [w.users.owner.id, w.users.head.id])
      await expect(earn(DAY_31, user)).rejects.toMatchObject(
        refused('BONUS_PART_EARNING'),
      );
    await earn(DAY_31, other);
    expect((await parts())[0]).toMatchObject({ recipient: other });
  });

  it('refuses an Admin flag and preserves a day-31 part already lost under an Admin', async () => {
    await working();
    await expect(
      w.db
        .runtime`update app.bonus_part set state = 'EARNED', earned_on = ${DAY_31},
        recipient_id = ${w.users.owner.id}, recipient_is_admin = true
        where application_id = ${w.app.id} and kind = 'DAY_30'`,
    ).rejects.toMatchObject(refused('BONUS_PART_EARNING'));
    await w.db.admin`update app.application set owner_id = ${admin}
      where id = ${w.app.id}`;
    await reassign(DAY_45, 2);
    await expect(earn(DAY_31, other)).rejects.toMatchObject(
      refused('BONUS_PART_EARNING'),
    );
    expect((await parts())[0]).toMatchObject({
      state: 'CANCELLED',
      recipient: admin,
    });
  });

  it('freezes paid and cancelled rows and the terms behind them', async () => {
    await working();
    await fail(DAY_45);
    await w.db.admin`update app.bonus_part set state = 'PAID',
      payout_month = '2026-12-01', paid_at = now(),
      paid_by = ${w.users.finance.id} where application_id = ${w.app.id}
      and kind = 'DAY_30'`;
    const update = (set: string, kind: string) =>
      w.db.runtime.unsafe(`update app.bonus_part set ${set}
        where application_id = '${w.app.id}' and kind = '${kind}'`);
    for (const [set, kind] of [
      ["payout_month = '2027-01-01'", 'DAY_30'],
      [`paid_by = '${w.users.headHr.id}'`, 'DAY_30'],
      ["expected_on = '2027-01-01'", 'DAY_30'],
      [`recipient_id = '${other}'`, 'PASS'],
      ['recipient_is_admin = true', 'PASS'],
      ['cancelled_at = now()', 'PASS'],
    ] as const)
      await expect(update(set, kind)).rejects.toMatchObject(
        refused('BONUS_PART_IMMUTABLE'),
      );
    await expect(update('updated_at = now()', 'DAY_30')).resolves.toBeDefined();
    await expect(
      w.db.runtime.unsafe(`update app.application set bonus_amount_minor = null,
        bonus_scheme = null where id = '${w.app.id}'`),
    ).rejects.toMatchObject(refused('BONUS_TERMS_IMMUTABLE'));
  });

  it('gives the client roles no access to bonus_part', async () => {
    const roles = await w.db.admin<{ role: string }[]>`
      select rolname as role from pg_roles
      where rolname in ('anon', 'authenticated', 'service_role')`;
    expect(roles.length).toBeGreaterThan(0);
    for (const { role } of roles) {
      const [row] = await w.db.admin<{ allowed: boolean }[]>`
        select has_table_privilege(${role}, 'app.bonus_part',
          'select, insert, update, delete') as allowed`;
      expect(row!.allowed, role).toBe(false);
    }
  });
});

describe('bonus_part scope matches can() [BONUS-20, D309]', () => {
  it('shows the same rows for each role', async () => {
    await working();
    await fail(DAY_45);
    await undo(DAY_45);
    const all = await run()
      .select({
        id: schema.bonusPart.id,
        verticalId: schema.bonusPart.verticalId,
        state: schema.bonusPart.state,
        recipientId: schema.bonusPart.recipientId,
        ownerId: schema.application.ownerId,
      })
      .from(schema.bonusPart)
      .innerJoin(
        schema.application,
        eq(schema.application.id, schema.bonusPart.applicationId),
      );
    expect(all.length).toBeGreaterThan(2);
    for (const actor of [
      'admin',
      'finance',
      'head',
      'owner',
      'sourcer',
      'lead',
      'hr',
    ] as const) {
      const auth = buildAuthContext({
        userId: w.users[actor].id as UserId,
        roles: w.users[actor].roles,
        aal: 'aal2',
        timezone: 'Europe/Kyiv',
      });
      const seen = await run()
        .select({ id: schema.bonusPart.id })
        .from(schema.bonusPart)
        .innerJoin(
          schema.application,
          eq(schema.application.id, schema.bonusPart.applicationId),
        )
        .where(and(scopeWhere(auth, 'bonus.read', bonusPartScope)));
      const allowed = all.filter((part) =>
        can(auth, 'bonus.read', {
          type: 'bonus_part',
          id: part.id,
          verticalId: part.verticalId as VerticalId,
          state: part.state,
          ownerId: part.ownerId as UserId,
          recipientId: part.recipientId as UserId | null,
        }),
      );
      expect(seen.map((row) => row.id).sort(), actor).toEqual(
        allowed.map((row) => row.id).sort(),
      );
    }
  });
});
