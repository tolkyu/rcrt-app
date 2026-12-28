import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { myTasksSchema } from '../../lib/schemas/tasks';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import { listMyTasks } from '../../server/services/tasks';
import { rewound } from '../support/rewound';
import { candidateContextFactory } from './candidate-context';
import { addUser, type User } from './comment-fixtures';
import { AT, offerFixtures, terms } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const NOW = '2026-11-23T09:00:00.000Z';
const ENTERED = '2026-11-18T09:00:00.000Z';
const PEOPLE = {
  owner: 'RECRUITER',
  headOwner: 'HEAD_RECRUITER',
  otherOwner: 'RECRUITER',
  sourcer: 'RECRUITER',
  recruiter: 'RECRUITER',
  head: 'HEAD_RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  hr: 'HR',
  admin: 'ADMIN',
  finance: 'FINANCE',
} as const satisfies Record<string, BuiltinRole>;
type Actor = keyof typeof PEOPLE;

interface Pair {
  ownId: string;
  otherId: string;
  candidateId: string;
  vacancyId: string;
  verticalId: string;
}

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let fix: Awaited<ReturnType<typeof offerFixtures>>;
let pair: Pair;
let users: Record<Actor, User>;

const as = (actor: Actor) => ({
  ...context('unused@demo', { as: users[actor].id, roles: users[actor].roles }),
  clock: fixedClock(new Date(NOW)),
});

const tasks = async (actor: Actor) => {
  const result = myTasksSchema.parse(await listMyTasks(as(actor)));
  return result.items.filter(
    (item) => item.kind === 'OFFER_ACCEPTED_ELSEWHERE',
  );
};
const applications = async (actor: Actor) =>
  (await tasks(actor)).map((item) => item.applicationId);

const outcomes = {
  DRAFT: {},
  SENT: () => fix.sent,
  EXPIRED: () => ({ ...fix.sent, expired_at: AT }),
  SUPERSEDED: () => ({
    ...fix.sent,
    superseded_at: AT,
    superseded_cause: 'CLOSED',
  }),
  ACCEPTED: () => ({
    ...fix.sent,
    accepted_at: AT,
    confirmed_start_date: '2026-12-01',
    answered_on: '2026-11-21',
  }),
} as const;

const giveOffer = (
  applicationId: string,
  status: keyof typeof outcomes = 'ACCEPTED',
) => {
  const extra = outcomes[status];
  return db.admin`insert into app.offer ${db.admin({
    ...terms,
    ...(typeof extra === 'function' ? extra() : extra),
    application_id: applicationId,
    version_no: 1,
    status,
    created_by: fix.userId,
  })}`;
};

const setOwner = (applicationId: string, actor: Actor) =>
  db.admin`update app.application set owner_id = ${users[actor].id}
    where id = ${applicationId}`;

const restore = async () => {
  await db.admin`delete from app.offer`;
  await db.admin`update app.candidate set deleted_at = null, deleted_by = null,
    delete_reason = null where id = ${pair.candidateId}`;
  await db.admin`update app.vacancy set deleted_at = null, deleted_by = null,
    delete_reason = null where deleted_at is not null`;
  await rewound(
    db.admin,
    (tx) => tx`update app.application set stage = 'OFFER',
    max_stage_reached = app.stage_rank('OFFER'), closed_at = null,
    closed_from_stage = null, closed_reason_code = null, closed_by = null,
    deleted_at = null, deleted_by = null, delete_reason = null,
    stage_entered_at = ${ENTERED}, sourcer_id = ${users.sourcer.id},
    team_lead_id = ${users.lead.id}, tl_decision = 'ACCEPTED'
    where id in (${pair.ownId}, ${pair.otherId})`,
  );
  await setOwner(pair.ownId, 'owner');
  await setOwner(pair.otherId, 'otherOwner');
};

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  fix = await offerFixtures(db.admin);
  const [found] = await db.admin<Pair[]>`
    select a.id as "ownId", b.id as "otherId", a.candidate_id as "candidateId",
      a.vacancy_id as "vacancyId", a.vertical_id as "verticalId"
    from app.application a
    join app.application b on b.vertical_id = a.vertical_id
      and b.candidate_id <> a.candidate_id
      and b.position_id is distinct from a.position_id
    join app.candidate c on c.id = a.candidate_id and c.deleted_at is null
    where a.stage = 'OFFER' and a.deleted_at is null and b.deleted_at is null
      and not exists (select 1 from app.application x
        where x.candidate_id = a.candidate_id and x.id <> a.id)
    order by a.id, b.id limit 1`;
  pair = found!;
  await db.admin`update app.application set candidate_id = ${pair.candidateId}
    where id = ${pair.otherId}`;
  const made = {} as Record<Actor, User>;
  for (const actor of Object.keys(PEOPLE) as Actor[]) {
    const role = PEOPLE[actor];
    const global = role === 'ADMIN' || role === 'FINANCE';
    made[actor] = await addUser(db, role, global ? null : pair.verticalId);
  }
  users = made;
}, 300_000);
afterAll(() => db.drop());
beforeEach(restore);

describe('task OFFER_ACCEPTED_ELSEWHERE: who gets it [ROUTE-11, D188, UI-01]', () => {
  beforeEach(async () => {
    await giveOffer(pair.otherId);
  });

  it('gives the owner of the other application one row with his own vacancy and no amount', async () => {
    const items = await tasks('owner');
    expect(items).toEqual([
      expect.objectContaining({
        applicationId: pair.ownId,
        candidateId: pair.candidateId,
        vacancyId: pair.vacancyId,
        source: 'SYSTEM',
        at: ENTERED,
      }),
    ]);
    expect(JSON.stringify(items)).not.toContain(
      String(terms.salary_amount_minor),
    );
    expect(JSON.stringify(items)).not.toContain(pair.otherId);
  });

  it('gives a Head Recruiter the row for an application he owns', async () => {
    await setOwner(pair.ownId, 'headOwner');
    expect(await applications('headOwner')).toEqual([pair.ownId]);
    expect(await applications('owner')).toEqual([]);
  });

  it.each([
    'otherOwner',
    'sourcer',
    'recruiter',
    'head',
    'lead',
    'headHr',
    'hr',
    'admin',
  ] as const)('gives %s nothing', async (actor) => {
    expect(await applications(actor)).toEqual([]);
  });

  it.each(['lead', 'headHr', 'hr', 'admin'] as const)(
    'gives %s nothing also as the owner',
    async (actor) => {
      await setOwner(pair.ownId, actor);
      expect(await applications(actor)).toEqual([]);
    },
  );

  it('answers 404 to Finance', async () => {
    await expect(tasks('finance')).rejects.toThrow(NotFoundError);
  });

  it('gives the owner of both applications a row for the other one only', async () => {
    await setOwner(pair.otherId, 'owner');
    expect(await applications('owner')).toEqual([pair.ownId]);
  });

  it('gives both owners a row when both offers are accepted', async () => {
    await giveOffer(pair.ownId);
    expect(await applications('owner')).toEqual([pair.ownId]);
    expect(await applications('otherOwner')).toEqual([pair.otherId]);
  });
});

describe('task OFFER_ACCEPTED_ELSEWHERE: when it is absent [ROUTE-11, D188]', () => {
  it.each(['DRAFT', 'SENT', 'EXPIRED', 'SUPERSEDED'] as const)(
    'ignores a %s offer of the other application',
    async (status) => {
      await giveOffer(pair.otherId, status);
      expect(await applications('owner')).toEqual([]);
    },
  );

  it('stays when the sibling with the accepted offer is on probation [VAC-02, ADR-030 §8]', async () => {
    await giveOffer(pair.otherId);
    await db.admin`update app.application set stage = 'PROBATION',
      max_stage_reached = app.stage_rank('PROBATION') where id = ${pair.otherId}`;
    expect(await applications('owner')).toEqual([pair.ownId]);
  });

  it('ignores an accepted offer of the own application', async () => {
    await giveOffer(pair.ownId);
    expect(await applications('owner')).toEqual([]);
  });

  it.each([
    [
      'the other application left «Офер»',
      () => db.admin`update app.application set stage = 'POLYGRAPH'
        where id = ${pair.otherId}`,
    ],
    [
      'the own application is closed',
      () => db.admin`update app.application set stage = 'WITHDRAWN',
        closed_from_stage = 'OFFER', closed_at = ${NOW} where id = ${pair.ownId}`,
    ],
    [
      'the other application is deleted',
      () => db.admin`update app.application set deleted_at = ${NOW},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = ${pair.otherId}`,
    ],
    [
      'the own application is deleted',
      () => db.admin`update app.application set deleted_at = ${NOW},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = ${pair.ownId}`,
    ],
    [
      'the candidate is deleted',
      () => db.admin`update app.candidate set deleted_at = ${NOW},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = ${pair.candidateId}`,
    ],
    [
      'the vacancy of the other application is deleted',
      () => db.admin`update app.vacancy set deleted_at = ${NOW},
        deleted_by = ${fix.userId}, delete_reason = 'Тест'
        where id = (select vacancy_id from app.application where id = ${pair.otherId})`,
    ],
  ])('is absent when %s', async (_name, change) => {
    await giveOffer(pair.otherId);
    expect(await applications('owner')).toEqual([pair.ownId]);
    await change();
    expect(await applications('owner')).toEqual([]);
  });
});
