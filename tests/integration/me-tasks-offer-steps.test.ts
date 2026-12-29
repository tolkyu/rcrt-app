import { applicationTasks } from '../support/application-tasks';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { myTasksSchema, type TaskKind } from '../../lib/schemas/tasks';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import { listMyTasks } from '../../server/services/tasks';
import { candidateContextFactory } from './candidate-context';
import { addUser, type User } from './comment-fixtures';
import { AT, offerFixtures, terms, UNTIL } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const NOW = '2026-11-23T09:00:00.000Z';
const ENTERED = '2026-11-18T09:00:00.000Z';
const PEOPLE = {
  headHr: 'HEAD_HR',
  secondHeadHr: 'HEAD_HR',
  hr: 'HR',
  foreignHeadHr: 'HEAD_HR',
  foreignHr: 'HR',
  recruiter: 'RECRUITER',
  head: 'HEAD_RECRUITER',
  lead: 'TEAM_LEAD',
  admin: 'ADMIN',
  finance: 'FINANCE',
} as const satisfies Record<string, BuiltinRole>;
type Actor = keyof typeof PEOPLE;

const OFFER_KINDS = [
  'OFFER_CREATE',
  'OFFER_SEND',
  'OFFER_ANSWER',
  'OFFER_RENEW',
] as const satisfies readonly TaskKind[];

interface Subject {
  id: string;
  candidateId: string;
  vacancyId: string;
  verticalId: string;
}

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let fix: Awaited<ReturnType<typeof offerFixtures>>;
let subject: Subject;
let users: Record<Actor, User>;

const rows = async (actor: Actor, now = NOW) => {
  const result = myTasksSchema.parse(
    await listMyTasks({
      ...context('unused@demo', {
        as: users[actor].id,
        roles: users[actor].roles,
      }),
      clock: fixedClock(new Date(now)),
    }),
  );
  return applicationTasks(result.items).filter(
    (item) =>
      item.applicationId === subject.id &&
      (OFFER_KINDS as readonly string[]).includes(item.kind),
  );
};
const kinds = async (actor: Actor, now = NOW) =>
  (await rows(actor, now)).map((item) => item.kind);

const states = {
  DRAFT: {},
  FORMED: () => ({ ...fix.letter, ...fix.term }),
  SENT: () => fix.sent,
  ACCEPTED: () => ({
    ...fix.sent,
    accepted_at: AT,
    confirmed_start_date: '2026-12-01',
    answered_on: '2026-11-21',
  }),
  DECLINED: () => ({
    ...fix.sent,
    declined_at: AT,
    decline_reason_code: 'OFFER_DECLINED_BY_CANDIDATE',
    answered_on: '2026-11-21',
  }),
  EXPIRED: () => ({ ...fix.sent, expired_at: AT }),
  SUPERSEDED: () => ({
    ...fix.sent,
    superseded_at: AT,
    superseded_cause: 'MOVED_BACK',
  }),
} as const;
type State = keyof typeof states;

const giveOffer = (state: State, versionNo = 1) => {
  const extra = states[state];
  return db.admin`insert into app.offer ${db.admin({
    ...terms,
    ...(typeof extra === 'function' ? extra() : extra),
    application_id: subject.id,
    version_no: versionNo,
    status: state === 'FORMED' ? 'DRAFT' : state,
    created_by: fix.userId,
  })}`;
};

const setVacancy = (status: 'OPEN' | 'ON_HOLD' | 'FILLED' | 'CANCELLED') =>
  db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update app.vacancy set status = ${status},
      closed_at = ${['FILLED', 'CANCELLED'].includes(status) ? NOW : null},
      cancelled_at = ${status === 'CANCELLED' ? NOW : null}
      where id = ${subject.vacancyId}`;
  });

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  fix = await offerFixtures(db.admin);
  const [found] = await db.admin<Subject[]>`
    select a.id, a.candidate_id as "candidateId", a.vacancy_id as "vacancyId",
      a.vertical_id as "verticalId"
    from app.application a
    join app.candidate c on c.id = a.candidate_id and c.deleted_at is null
      and c.vertical_id = a.vertical_id
    join app.vacancy v on v.id = a.vacancy_id and v.status = 'OPEN'
      and v.deleted_at is null
    where a.stage = 'OFFER' and a.deleted_at is null
    order by a.id limit 1`;
  subject = found!;
  const [other] = await db.admin<{ id: string }[]>`select id from app.vertical
    where id <> ${subject.verticalId} order by id limit 1`;
  const made = {} as Record<Actor, User>;
  for (const actor of Object.keys(PEOPLE) as Actor[]) {
    const role = PEOPLE[actor];
    const vertical =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? other!.id
          : subject.verticalId;
    made[actor] = await addUser(db, role, vertical);
  }
  users = made;
}, 300_000);
afterAll(() => db.drop());

beforeEach(async () => {
  await db.admin`delete from app.offer`;
  await db.admin`update app.candidate set deleted_at = null, deleted_by = null,
    delete_reason = null where id = ${subject.candidateId}`;
  await db.admin`update app.vacancy set deleted_at = null, deleted_by = null,
    delete_reason = null where id = ${subject.vacancyId}`;
  await db.admin`update app.application set stage = 'OFFER', deleted_at = null,
    deleted_by = null, delete_reason = null, stage_entered_at = ${ENTERED}
    where id = ${subject.id}`;
  await setVacancy('OPEN');
});

const EXPECTED: readonly [
  string,
  readonly State[],
  TaskKind | null,
  TaskKind | null,
][] = [
  ['no version', [], 'OFFER_CREATE', null],
  ['a draft', ['DRAFT'], 'OFFER_SEND', null],
  ['a draft with a letter', ['FORMED'], 'OFFER_SEND', null],
  ['a sent version', ['SENT'], 'OFFER_ANSWER', 'OFFER_ANSWER'],
  ['an accepted version', ['ACCEPTED'], null, null],
  ['a declined version', ['DECLINED'], 'OFFER_RENEW', null],
  ['an expired version', ['EXPIRED'], 'OFFER_RENEW', null],
  ['a superseded version', ['SUPERSEDED'], 'OFFER_CREATE', null],
  ['a draft after a refusal', ['DECLINED', 'DRAFT'], 'OFFER_SEND', null],
  [
    'a sent version after an expired one',
    ['EXPIRED', 'SENT'],
    'OFFER_ANSWER',
    'OFFER_ANSWER',
  ],
];

describe('offer tasks by the latest version [UI-01, D273]', () => {
  it.each(EXPECTED)(
    '%s: at most one task for Head HR and HR',
    async (_name, versions, headKind, hrKind) => {
      for (const [index, state] of versions.entries())
        await giveOffer(state, index + 1);
      const head = headKind ? [headKind] : [];
      expect(await kinds('headHr')).toEqual(head);
      expect(await kinds('secondHeadHr')).toEqual(head);
      expect(await kinds('hr')).toEqual(hrKind ? [hrKind] : []);
    },
  );

  it('keeps one row for a person who is both Head HR and HR', async () => {
    await db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${users.secondHeadHr.id}, 'HR', ${subject.verticalId})`;
    const both = users.secondHeadHr;
    users.secondHeadHr = {
      id: both.id,
      roles: [...both.roles, { role: 'HR', verticalId: subject.verticalId }],
    };
    await giveOffer('SENT');
    expect(await kinds('secondHeadHr')).toEqual(['OFFER_ANSWER']);
    users.secondHeadHr = both;
  });

  it('carries the stage date and no amount or offer date', async () => {
    await giveOffer('SENT');
    const [row] = await rows('headHr');
    expect(row).toMatchObject({
      candidateId: subject.candidateId,
      vacancyId: subject.vacancyId,
      at: ENTERED,
    });
    const text = JSON.stringify(row);
    for (const value of [
      String(terms.salary_amount_minor),
      terms.start_date,
      fix.term.letter_date,
      fix.term.valid_through,
    ])
      expect(text).not.toContain(value);
  });

  it('counts a sent version as expired from the exact end of the term', async () => {
    await giveOffer('SENT');
    const before = new Date(Date.parse(UNTIL) - 1).toISOString();
    expect(await kinds('headHr', before)).toEqual(['OFFER_ANSWER']);
    expect(await kinds('hr', before)).toEqual(['OFFER_ANSWER']);
    expect(await kinds('headHr', UNTIL)).toEqual(['OFFER_RENEW']);
    expect(await kinds('hr', UNTIL)).toEqual([]);
  });
});

describe('offer tasks: who does not get them [UI-01, ADR-029 §13]', () => {
  it.each([
    'foreignHeadHr',
    'foreignHr',
    'recruiter',
    'head',
    'lead',
    'admin',
  ] as const)('gives %s nothing in any state', async (actor) => {
    expect(await kinds(actor)).toEqual([]);
    for (const state of ['DRAFT', 'SENT', 'DECLINED'] as const) {
      await db.admin`delete from app.offer`;
      await giveOffer(state);
      expect(await kinds(actor)).toEqual([]);
    }
  });

  it('answers 404 to Finance', async () => {
    await expect(rows('finance')).rejects.toThrow(NotFoundError);
  });
});

describe('offer tasks by vacancy status [UI-01, D270]', () => {
  it.each([
    ['ON_HOLD', [], ['OFFER_CREATE']],
    ['FILLED', [], ['OFFER_CREATE']],
    ['CANCELLED', [], []],
    ['ON_HOLD', ['DRAFT'], []],
    ['FILLED', ['DRAFT'], []],
    ['CANCELLED', ['DRAFT'], []],
    ['ON_HOLD', ['SENT'], ['OFFER_ANSWER']],
    ['CANCELLED', ['SENT'], ['OFFER_ANSWER']],
    ['CANCELLED', ['DECLINED'], ['OFFER_RENEW']],
    ['CANCELLED', ['SUPERSEDED'], []],
  ] as const)(
    'on a %s vacancy with %j gives Head HR %j',
    async (status, versions, expected) => {
      for (const state of versions) await giveOffer(state);
      await setVacancy(status);
      expect(await kinds('headHr')).toEqual(expected);
    },
  );
});

describe('offer tasks of a dead application [UI-01]', () => {
  it.each([
    [
      'left «Офер»',
      () => db.admin`update app.application set stage = 'POLYGRAPH'
        where id = ${subject.id}`,
    ],
    [
      'is deleted',
      () => db.admin`update app.application set deleted_at = ${NOW},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = ${subject.id}`,
    ],
    [
      'lost its candidate',
      () => db.admin`update app.candidate set deleted_at = ${NOW},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = ${subject.candidateId}`,
    ],
    [
      'lost its vacancy',
      () => db.admin`update app.vacancy set deleted_at = ${NOW},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = ${subject.vacancyId}`,
    ],
  ])('are absent when it %s', async (_name, change) => {
    await giveOffer('SENT');
    expect(await kinds('headHr')).toEqual(['OFFER_ANSWER']);
    await change();
    expect(await kinds('headHr')).toEqual([]);
    expect(await kinds('hr')).toEqual([]);
  });
});
