import { applicationTasks } from '../support/application-tasks';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { myTasksSchema, type TaskKind } from '../../lib/schemas/tasks';
import type { BuiltinRole } from '../../server/authz/types';
import {
  demoApplicationId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import { listMyTasks } from '../../server/services/tasks';
import { candidateContextFactory } from './candidate-context';
import { addUser, pickApplication, type User } from './comment-fixtures';
import { AT, offerFixtures } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const PEOPLE = {
  owner: 'RECRUITER',
  otherRecruiter: 'RECRUITER',
  lead: 'TEAM_LEAD',
  otherLead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  hr: 'HR',
  head: 'HEAD_RECRUITER',
  admin: 'ADMIN',
  finance: 'FINANCE',
  foreignHeadHr: 'HEAD_HR',
  foreignHr: 'HR',
  foreignLead: 'TEAM_LEAD',
  foreignRecruiter: 'RECRUITER',
} as const satisfies Record<string, BuiltinRole>;
type Actor = keyof typeof PEOPLE;

const END = '2027-05-29';
const RUNNING = '2027-05-20T09:00:00.000Z';
const PLANNED = '2027-03-01';
const FIRST_DAY = '2027-03-02T09:00:00.000Z';

interface Subject {
  id: string;
  candidateId: string;
  vacancyId: string;
  verticalId: string;
}

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let fix: Awaited<ReturnType<typeof offerFixtures>>;
let running: Subject;
let waiting: Subject;
let users: Record<Actor, User>;

const tasks = async (user: User, now: string) =>
  myTasksSchema.parse(
    await listMyTasks({
      ...context('unused@demo', { as: user.id, roles: user.roles }),
      clock: fixedClock(new Date(now)),
    }),
  );

const probationRows = async (actor: Actor, now = RUNNING) =>
  applicationTasks((await tasks(users[actor], now)).items).filter((item) =>
    item.kind.startsWith('PROBATION_'),
  );

const rowsOf = async (subject: Subject, actor: Actor, now: string) =>
  (await probationRows(actor, now)).filter(
    (item) => item.applicationId === subject.id,
  );
const endRows = (actor: Actor, now = RUNNING) => rowsOf(running, actor, now);
const firstRows = (actor: Actor, now = FIRST_DAY) =>
  rowsOf(waiting, actor, now);
const kindsOf = (rows: readonly { kind: TaskKind }[]) =>
  rows.map((row) => row.kind);

const change = (run: (tx: typeof db.admin) => Promise<unknown>) =>
  db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await run(tx as unknown as typeof db.admin);
  });

const setEnd = (end: string) =>
  change(
    (tx) => tx`update app.probation set planned_end_date = ${end}::date,
      start_date = ${end}::date - (probation_days - 1)
      where application_id = ${running.id}`,
  );

const setVacancy = (
  subject: Subject,
  status: 'OPEN' | 'ON_HOLD' | 'FILLED' | 'CANCELLED',
) =>
  change(
    (tx) => tx`update app.vacancy set status = ${status},
      closed_at = ${['FILLED', 'CANCELLED'].includes(status) ? AT : null},
      cancelled_at = ${status === 'CANCELLED' ? AT : null}
      where id = ${subject.vacancyId}`,
  );

const giveOffer = (status: 'ACCEPTED' | 'SENT' | 'SUPERSEDED') =>
  db.admin`insert into app.offer ${db.admin({
    ...fix.sent,
    salary_amount_minor: 250_000,
    salary_currency: 'USD',
    gross_net: 'NET',
    pay_period: 'MONTH',
    start_date: PLANNED,
    probation_days: 90,
    application_id: waiting.id,
    version_no: 1,
    status,
    created_by: fix.userId,
    ...(status === 'ACCEPTED' && {
      accepted_at: AT,
      confirmed_start_date: PLANNED,
      answered_on: '2026-11-21',
    }),
    ...(status === 'SUPERSEDED' && {
      superseded_at: AT,
      superseded_cause: 'MOVED_BACK',
    }),
  })}`;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  fix = await offerFixtures(db.admin);
  const [found] = await db.admin<Subject[]>`
    select id, candidate_id as "candidateId", vacancy_id as "vacancyId",
      vertical_id as "verticalId" from app.application
    where id = ${demoApplicationId('ihor-bondarenko', 0)}`;
  running = found!;
  waiting = await pickApplication(db, 'OFFER', [], running.verticalId);
  const [other] = await db.admin<{ id: string }[]>`select id from app.vertical
    where id <> ${running.verticalId} order by id limit 1`;
  const made = {} as Record<Actor, User>;
  for (const actor of Object.keys(PEOPLE) as Actor[]) {
    const role = PEOPLE[actor];
    const vertical =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? other!.id
          : running.verticalId;
    made[actor] = await addUser(db, role, vertical);
  }
  users = made;
}, 300_000);
afterAll(() => db.drop());

beforeEach(async () => {
  await db.admin`delete from app.offer where application_id = ${waiting.id}`;
  for (const subject of [running, waiting]) {
    await db.admin`update app.candidate set deleted_at = null, deleted_by = null,
      delete_reason = null where id = ${subject.candidateId}`;
    await change(
      (tx) => tx`update app.vacancy set deleted_at = null, deleted_by = null,
        delete_reason = null where id = ${subject.vacancyId}`,
    );
    await setVacancy(subject, 'OPEN');
  }
  await change(
    (tx) => tx`update app.application set stage = 'PROBATION',
      owner_id = ${users.owner.id}, team_lead_id = ${users.lead.id},
      deleted_at = null, deleted_by = null, delete_reason = null
      where id = ${running.id}`,
  );
  await change(
    (tx) => tx`update app.application set stage = 'OFFER',
      owner_id = ${users.owner.id} where id = ${waiting.id}`,
  );
  await change(
    (
      tx,
    ) => tx`update app.probation set status = 'ACTIVE', actual_end_date = null,
      closed_at = null, closed_by = null, passed_by_override = false,
      fail_reason_code = null where application_id = ${running.id}`,
  );
  await setEnd(END);
});

const ENDING_AUDIENCE = ['owner', 'lead', 'headHr'] as const;
const ENDING_DENIED = [
  'otherRecruiter',
  'otherLead',
  'hr',
  'head',
  'admin',
  'foreignHeadHr',
  'foreignHr',
  'foreignLead',
  'foreignRecruiter',
] as const;

describe('probation ending tasks: audience [PROB-06, D287]', () => {
  it.each(ENDING_AUDIENCE)('gives %s one row, then overdue', async (actor) => {
    expect(await endRows(actor)).toEqual([
      expect.objectContaining({
        kind: 'PROBATION_ENDING',
        daysLeft: 9,
        candidateId: running.candidateId,
        vacancyId: running.vacancyId,
        at: '2027-05-28T21:00:00.000Z',
      }),
    ]);
    expect(await endRows(actor, '2027-06-02T09:00:00.000Z')).toEqual([
      expect.objectContaining({ kind: 'PROBATION_OVERDUE', overdue: true }),
    ]);
  });

  it.each(ENDING_DENIED)('gives %s nothing', async (actor) => {
    expect(await endRows(actor)).toEqual([]);
    expect(await endRows(actor, '2027-06-02T09:00:00.000Z')).toEqual([]);
  });

  it('answers 404 to Finance', async () => {
    await expect(endRows('finance')).rejects.toThrow(NotFoundError);
  });

  it('keeps one row for a person who is owner, Team Lead and Head HR', async () => {
    await db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${users.otherLead.id}, 'HEAD_HR', ${running.verticalId}),
        (${users.otherLead.id}, 'RECRUITER', ${running.verticalId})`;
    await change(
      (tx) => tx`update app.application set owner_id = ${users.otherLead.id},
        team_lead_id = ${users.otherLead.id} where id = ${running.id}`,
    );
    const all: User = {
      id: users.otherLead.id,
      roles: (['TEAM_LEAD', 'HEAD_HR', 'RECRUITER'] as const).map((role) => ({
        role,
        verticalId: running.verticalId,
      })),
    };
    const { items } = await tasks(all, RUNNING);
    expect(
      applicationTasks(items).filter(
        (item) =>
          item.applicationId === running.id &&
          item.kind.startsWith('PROBATION_'),
      ),
    ).toHaveLength(1);
    await db.admin`delete from app.user_role where user_id = ${users.otherLead.id}
      and role <> 'TEAM_LEAD'`;
  });

  it('moves the row from the former Team Lead to the new one', async () => {
    await change(
      (tx) => tx`update app.application set team_lead_id = ${users.otherLead.id}
        where id = ${running.id}`,
    );
    expect(await endRows('lead')).toEqual([]);
    expect(kindsOf(await endRows('otherLead'))).toEqual(['PROBATION_ENDING']);
  });
});

describe('probation ending tasks: day bounds in Kyiv [PROB-06, PROB-08]', () => {
  it.each([
    ['15 days before', '2027-05-14T09:00:00Z', null],
    ['one ms before Kyiv midnight', '2027-05-14T20:59:59.999Z', null],
    ['at Kyiv midnight', '2027-05-14T21:00:00Z', 14],
    ['7 days before', '2027-05-22T09:00:00Z', 7],
    ['1 day before', '2027-05-28T09:00:00Z', 1],
    ['on the last day', '2027-05-29T20:59:59.999Z', 0],
  ] as const)('%s', async (_name, now, daysLeft) => {
    const rows = await endRows('lead', now);
    expect(rows).toEqual(
      daysLeft === null
        ? []
        : [expect.objectContaining({ kind: 'PROBATION_ENDING', daysLeft })],
    );
  });

  it('is overdue from the day after the end, every day until closed', async () => {
    for (const now of ['2027-05-29T21:00:00Z', '2027-08-01T09:00:00Z'])
      expect(kindsOf(await endRows('lead', now))).toEqual([
        'PROBATION_OVERDUE',
      ]);
  });

  it.each([
    ['autumn night', '2027-10-30', '2027-10-30T21:00:00.000Z'],
    ['day after the autumn night', '2027-10-31', '2027-10-31T22:00:00.000Z'],
    ['spring night', '2027-03-27', '2027-03-27T22:00:00.000Z'],
    ['day after the spring night', '2027-03-28', '2027-03-28T21:00:00.000Z'],
  ])('turns overdue at Kyiv midnight: %s', async (_name, end, midnight) => {
    await setEnd(end);
    const before = new Date(Date.parse(midnight) - 1).toISOString();
    expect(await endRows('lead', before)).toEqual([
      expect.objectContaining({ kind: 'PROBATION_ENDING', daysLeft: 0 }),
    ]);
    expect(kindsOf(await endRows('lead', midnight))).toEqual([
      'PROBATION_OVERDUE',
    ]);
  });
});

describe('probation ending tasks: when the row is gone [PROB-06]', () => {
  it.each(['ON_HOLD', 'FILLED', 'CANCELLED'] as const)(
    'stays on a %s vacancy',
    async (status) => {
      await setVacancy(running, status);
      expect(kindsOf(await endRows('headHr'))).toEqual(['PROBATION_ENDING']);
    },
  );

  it.each([
    [
      'the probation is closed',
      () =>
        change(
          (tx) => tx`update app.probation set status = 'PASSED',
            actual_end_date = ${END}, closed_at = ${AT}, closed_by = ${fix.userId}
            where application_id = ${running.id}`,
        ),
    ],
    [
      'the candidate is deleted',
      () => db.admin`update app.candidate set deleted_at = ${AT},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = ${running.candidateId}`,
    ],
    [
      'the application is deleted',
      () =>
        change(
          (tx) => tx`update app.application set deleted_at = ${AT},
            deleted_by = ${fix.userId}, delete_reason = 'Тест'
            where id = ${running.id}`,
        ),
    ],
    [
      'the vacancy is deleted',
      () =>
        change(
          (tx) => tx`update app.vacancy set deleted_at = ${AT},
            deleted_by = ${fix.userId}, delete_reason = 'Тест'
            where id = ${running.vacancyId}`,
        ),
    ],
  ])('when %s', async (_name, act) => {
    await act();
    for (const actor of ENDING_AUDIENCE)
      expect(await endRows(actor)).toEqual([]);
  });
});

describe('first day task [PROB-01, D287]', () => {
  beforeEach(async () => {
    await giveOffer('ACCEPTED');
  });

  it.each(['headHr', 'hr'] as const)('gives %s the row', async (actor) => {
    expect(await firstRows(actor)).toEqual([
      expect.objectContaining({
        kind: 'PROBATION_FIRST_DAY',
        overdue: false,
        at: '2027-02-28T22:00:00.000Z',
      }),
    ]);
  });

  it.each([
    'owner',
    'lead',
    'head',
    'admin',
    'foreignHeadHr',
    'foreignHr',
  ] as const)('gives %s nothing', async (actor) => {
    expect(await firstRows(actor)).toEqual([]);
  });

  it('answers 404 to Finance', async () => {
    await expect(firstRows('finance')).rejects.toThrow(NotFoundError);
  });

  it.each([
    ['the day before the planned date', '2027-02-28T21:59:59.999Z', null],
    ['the planned date', '2027-02-28T22:00:00Z', false],
    ['planned + 3', '2027-03-04T21:59:59.999Z', false],
    ['planned + 4', '2027-03-04T22:00:00Z', true],
  ] as const)('on %s', async (_name, now, overdue) => {
    expect(await firstRows('hr', now)).toEqual(
      overdue === null ? [] : [expect.objectContaining({ overdue })],
    );
  });

  it.each([
    ['OPEN', 1],
    ['FILLED', 1],
    ['ON_HOLD', 0],
    ['CANCELLED', 0],
  ] as const)('on a %s vacancy gives %i row', async (status, count) => {
    await setVacancy(waiting, status);
    expect(await firstRows('hr')).toHaveLength(count);
  });

  it.each(['SENT', 'SUPERSEDED'] as const)(
    'is absent with a %s offer',
    async (status) => {
      await db.admin`delete from app.offer where application_id = ${waiting.id}`;
      await giveOffer(status);
      expect(await firstRows('hr')).toEqual([]);
    },
  );

  it('is absent once the application left «Офер» or the candidate is deleted', async () => {
    await change(
      (tx) => tx`update app.application set stage = 'POLYGRAPH'
        where id = ${waiting.id}`,
    );
    expect(await firstRows('hr')).toEqual([]);
    await change(
      (tx) => tx`update app.application set stage = 'OFFER'
        where id = ${waiting.id}`,
    );
    await db.admin`update app.candidate set deleted_at = ${AT},
      deleted_by = ${fix.userId}, delete_reason = 'Тест'
      where id = ${waiting.candidateId}`;
    expect(await firstRows('hr')).toEqual([]);
  });
});

describe('probation tasks after a candidate transfer [CAND-06, D287]', () => {
  const moved = async (user: User, subjects: readonly Subject[]) =>
    applicationTasks((await tasks(user, RUNNING)).items)
      .filter(
        (item) =>
          /^(PROBATION|POLYGRAPH|OFFER)_/.test(item.kind) &&
          subjects.some(({ id }) => id === item.applicationId),
      )
      .map((item) => item.kind)
      .sort();

  const mixedUser = async (role: BuiltinRole, from: string, to: string) => {
    const user = await addUser(db, role, from);
    await db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${user.id}, 'RECRUITER', ${to})`;
    user.roles.push({ role: 'RECRUITER', verticalId: to });
    return user;
  };

  const restage = (subject: Subject, stage: string, maxStage: number) =>
    change(
      (tx) => tx`update app.application set stage = ${stage},
        max_stage_reached = ${maxStage} where id = ${subject.id}`,
    );

  const stageOf = async (subject: Subject) => {
    const [row] = await db.admin<{ stage: string; maxStage: number }[]>`
      select stage, max_stage_reached as "maxStage" from app.application
      where id = ${subject.id}`;
    return row!;
  };

  const reassign = (
    subject: Subject,
    { verticalId, ownerId }: { verticalId: string; ownerId: string | null },
  ) =>
    change(
      (tx) => tx`update app.candidate set vertical_id = ${verticalId},
        owner_id = ${ownerId} where id = ${subject.candidateId}`,
    );

  const ownerOf = async (subject: Subject) => {
    const [row] = await db.admin<{ ownerId: string | null }[]>`
      select owner_id as "ownerId" from app.candidate
      where id = ${subject.candidateId}`;
    return row!.ownerId;
  };

  it('gives the old vertical no rows, also to a Recruiter of the new one', async () => {
    const from = running.verticalId;
    const to = users.foreignHr.roles[0]!.verticalId!;
    const offering = await pickApplication(db, 'NEW', [], from);
    const checked = await pickApplication(db, 'IN_WORK', [], from);
    const subjects = [running, waiting, offering, checked];
    const lead = await mixedUser('TEAM_LEAD', from, to);
    const head = await mixedUser('HEAD_HR', from, to);
    await giveOffer('ACCEPTED');
    await change(
      (tx) => tx`update app.application set team_lead_id = ${lead.id}
        where id = ${running.id}`,
    );
    const originals = [
      [offering, await stageOf(offering)],
      [checked, await stageOf(checked)],
    ] as const;
    await restage(offering, 'OFFER', 6);
    await restage(checked, 'POLYGRAPH', 5);
    await db.admin`insert into app.polygraph (application_id, attempt_no, status)
      values (${checked.id}, 1, 'UNASSIGNED')`;
    const viewers = [lead, head, users.owner, users.headHr, users.hr];
    const transfers = await Promise.all(
      subjects.map(async (subject) => ({
        subject,
        ownerId: await ownerOf(subject),
        newOwnerId: subject === running ? lead.id : head.id,
      })),
    );
    try {
      expect(await moved(lead, subjects)).toEqual(['PROBATION_ENDING']);
      expect(await moved(head, subjects)).toEqual([
        'OFFER_CREATE',
        'POLYGRAPH_ASSIGN',
        'PROBATION_ENDING',
        'PROBATION_FIRST_DAY',
      ]);
      for (const { subject, newOwnerId } of transfers)
        await reassign(subject, { verticalId: to, ownerId: newOwnerId });
      for (const viewer of viewers)
        expect(await moved(viewer, subjects)).toEqual([]);
    } finally {
      for (const { subject, ownerId } of transfers)
        await reassign(subject, { verticalId: from, ownerId });
      await db.admin`delete from app.polygraph
        where application_id = ${checked.id}`;
      for (const [subject, { stage, maxStage }] of originals)
        await restage(subject, stage, maxStage);
    }
  });
});

describe('probation tasks: badge and list [UI-01]', () => {
  it('counts exactly the listed rows, overdue first', async () => {
    await giveOffer('ACCEPTED');
    const result = await tasks(users.headHr, '2027-05-20T09:00:00.000Z');
    expect(result.total).toBe(result.items.length);
    const own = applicationTasks(result.items).filter((item) =>
      [running.id, waiting.id].includes(item.applicationId),
    );
    expect(kindsOf(own)).toEqual(['PROBATION_FIRST_DAY', 'PROBATION_ENDING']);
  });
});
