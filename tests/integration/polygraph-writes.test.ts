import { applicationTasks } from '../support/application-tasks';
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { CANDIDATE_WRITE_RATE_LIMIT } from '../../lib/schemas/candidate-create';
import type { BuiltinRole, UserId } from '../../server/authz/types';
import { buildAuthContext } from '../../server/authz/context';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  RateLimitedError,
  ValidationError,
} from '../../server/http/errors';
import { listApplicationBoard } from '../../server/services/application-board';
import { rejectApplication } from '../../server/services/application-close';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { getApplication } from '../../server/services/application-read';
import { listCalendar } from '../../server/services/calendar';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  assignPolygraph,
  listPolygraphAssignees,
} from '../../server/services/polygraph-assign';
import { recordPolygraphNoShow } from '../../server/services/polygraph-no-show';
import { schedulePolygraph } from '../../server/services/polygraph-schedule';
import { listMyTasks } from '../../server/services/tasks';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let app: App;
let otherVertical: string;
let users: Record<Actor, User>;

const ACTORS = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'lead',
  'headHr',
  'hr',
  'hr2',
  'finance',
  'foreignHeadHr',
  'foreignHr',
] as const;
type Actor = (typeof ACTORS)[number];

const ROLE_OF: Record<Actor, BuiltinRole> = {
  admin: 'ADMIN',
  head: 'HEAD_RECRUITER',
  owner: 'RECRUITER',
  sourcer: 'RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  hr: 'HR',
  hr2: 'HR',
  finance: 'FINANCE',
  foreignHeadHr: 'HEAD_HR',
  foreignHr: 'HR',
};

const START = Date.parse(FIXED_CLOCK_ISO);
const FUTURE = '2027-01-14T11:00:00+02:00';
const LATER = '2027-01-15T14:00:00+02:00';
const AFTER_START = new Date('2027-01-14T10:00:00Z');
const CITY = 'Тестове місто';
const ADDRESS = 'вул. Перевірочна, 7';
const NOTE = 'Не відповідав на дзвінки зранку';

let tick = 0;
const nextTime = () => new Date(START + ++tick * 120_000);

const as = (user: User, at: Date = nextTime()) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(at),
});

interface Seeded {
  status?: string;
  hr?: User | null;
  scheduledAt?: string | null;
}

async function reset({
  status = 'UNASSIGNED',
  hr = null,
  scheduledAt = null,
}: Seeded = {}) {
  await db.admin`delete from app.polygraph where application_id = ${app.id}`;
  const placed = scheduledAt !== null;
  await db.admin`insert into app.polygraph
    (application_id, attempt_no, status, hr_user_id, city, address, scheduled_at)
    values (${app.id}, 1, ${status}, ${hr?.id ?? null},
      ${placed ? CITY : null}, ${placed ? ADDRESS : null}, ${scheduledAt})`;
  await db.admin`update app.application set stage = 'POLYGRAPH', max_stage_reached = 5,
    version = 1, closed_at = null, closed_by = null, closed_from_stage = null,
    closed_reason_code = null where id = ${app.id}`;
  await recountStageCounts(drizzle(db.runtime, { schema }));
}

const attempt = async () =>
  (
    await db.admin`select status, hr_user_id as "hrUserId", city, address,
      directions, location_id as "locationId", scheduled_at as "scheduledAt",
      rescheduled_at as "rescheduledAt", no_show_comment as "noShowComment"
      from app.polygraph where application_id = ${app.id}`
  )[0]!;

const take = (
  user: User,
  body: { hrUserId?: string; expectedVersion?: number } = {},
  key: string = randomUUID(),
  at?: Date,
) =>
  assignPolygraph(
    as(user, at),
    app.id,
    { expectedVersion: 1, hrUserId: user.id, ...body },
    key,
  );

const plan = (
  user: User,
  body: Partial<Parameters<typeof schedulePolygraph>[2]> = {},
  key: string = randomUUID(),
  at?: Date,
) =>
  schedulePolygraph(
    as(user, at),
    app.id,
    {
      expectedVersion: 1,
      city: CITY,
      address: ADDRESS,
      scheduledAt: FUTURE,
      ...body,
    },
    key,
  );

const missed = (
  user: User,
  expectedVersion = 1,
  key: string = randomUUID(),
  at: Date = AFTER_START,
) =>
  recordPolygraphNoShow(
    as(user, at),
    app.id,
    { expectedVersion, comment: NOTE },
    key,
  );

const eventsOf = () =>
  db.admin<{ type: string; payload: Record<string, unknown> }[]>`
    select type, payload from app.entity_event
    where application_id = ${app.id} and type like 'polygraph.%' order by id`;

const clearTrail = async () => {
  await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
  await db.admin`alter table app.entity_event disable trigger user`;
  await db.admin`delete from app.entity_event
    where application_id = ${app.id} and type like 'polygraph.%'`;
  await db.admin`alter table app.entity_event enable trigger user`;
};

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'POLYGRAPH');
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  otherVertical = vertical!.id;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const role = ROLE_OF[actor];
    const verticalId =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? otherVertical
          : app.verticalId;
    made[actor] = await addUser(db, role, verticalId, `Учасник ${actor}`);
  }
  users = made;
  await db.admin`update app.application set owner_id = ${users.owner.id},
    sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
    where id = ${app.id}`;
}, 300_000);
afterAll(() => db.drop());
beforeEach(async () => {
  await reset();
  await clearTrail();
});

const writers: readonly Actor[] = ['admin', 'headHr', 'hr'];
const forbidden: readonly Actor[] = ['head', 'owner', 'sourcer', 'lead'];
const hidden: readonly Actor[] = ['finance', 'foreignHeadHr', 'foreignHr'];

const commands = [
  {
    name: 'assign',
    seed: () => ({}),
    run: (user: User) =>
      take(user, user.id === users.admin.id ? { hrUserId: users.hr.id } : {}),
  },
  {
    name: 'schedule',
    seed: () => ({ status: 'ASSIGNED', hr: users.hr2 }),
    run: (user: User) => plan(user),
  },
  {
    name: 'new date',
    seed: () => ({
      status: 'SCHEDULED',
      hr: users.hr2,
      scheduledAt: FUTURE,
    }),
    run: (user: User) => plan(user, { scheduledAt: LATER }),
  },
  {
    name: 'no-show',
    seed: () => ({
      status: 'SCHEDULED',
      hr: users.hr2,
      scheduledAt: FUTURE,
    }),
    run: (user: User) => missed(user),
  },
];

describe.each(commands)('$name by role [POLY-01, POLY-02]', ({ seed, run }) => {
  beforeEach(() => reset(seed()));

  it.each(writers)('is allowed for %s', async (actor) => {
    await expect(run(users[actor])).resolves.toMatchObject({
      stage: 'POLYGRAPH',
      version: 2,
    });
  });

  it.each(forbidden)('is forbidden for %s', async (actor) => {
    await expect(run(users[actor])).rejects.toBeInstanceOf(ForbiddenError);
    expect(await eventsOf()).toEqual([]);
  });

  it.each(hidden)('is not found for %s', async (actor) => {
    await expect(run(users[actor])).rejects.toBeInstanceOf(NotFoundError);
    expect(await eventsOf()).toEqual([]);
  });
});

const multi = async (
  ...roles: [BuiltinRole, string | null][]
): Promise<User> => {
  const [[firstRole, firstVertical], ...rest] = roles as [
    [BuiltinRole, string | null],
    ...[BuiltinRole, string | null][],
  ];
  const user = await addUser(db, firstRole, firstVertical);
  for (const [role, verticalId] of rest) {
    await db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${user.id}, ${role}, ${verticalId})`;
    user.roles.push({ role, verticalId });
  }
  return user;
};

describe('users with several roles [PRD §2.3, D246]', () => {
  it('lets HR who is also Head HR assign another person', async () => {
    const both = await multi(
      ['HR', app.verticalId],
      ['HEAD_HR', app.verticalId],
    );
    await expect(take(both, { hrUserId: users.hr.id })).resolves.toBeDefined();
  });

  it('refuses HR rights held only in another vertical', async () => {
    const mixed = await multi(
      ['HEAD_RECRUITER', app.verticalId],
      ['HEAD_HR', otherVertical],
    );
    await expect(take(mixed)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('checks the stage for an owner who also holds HR before «Поліграф»', async () => {
    const mixed = await multi(
      ['RECRUITER', app.verticalId],
      ['HR', app.verticalId],
    );
    await reset({ status: 'ASSIGNED', hr: users.hr });
    await db.admin`update app.application set stage = 'IN_WORK',
      max_stage_reached = 2, tl_decision = null, owner_id = ${mixed.id} where id = ${app.id}`;
    await expect(plan(mixed)).rejects.toBeInstanceOf(InvalidTransitionError);
    await expect(plan(users.hr)).rejects.toBeInstanceOf(NotFoundError);
    await db.admin`update app.application set owner_id = ${users.owner.id}
      where id = ${app.id}`;
  });

  it('refuses a command outside the stage', async () => {
    await db.admin`update app.application set stage = 'OFFER',
      max_stage_reached = 6 where id = ${app.id}`;
    await expect(take(users.headHr)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });

  it('re-reads the actor roles under the lock', async () => {
    const gone = await addUser(db, 'HR', app.verticalId);
    await db.admin`delete from app.user_role where user_id = ${gone.id}`;
    await expect(take(gone)).rejects.toBeInstanceOf(NotFoundError);
  });
});

const fieldError = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).errors;
};

describe('assignment [POLY-01, D246]', () => {
  it('stores the person, bumps the version and writes the trail', async () => {
    await take(users.headHr, { hrUserId: users.hr.id });
    expect(await attempt()).toMatchObject({
      status: 'ASSIGNED',
      hrUserId: users.hr.id,
    });
    expect(await eventsOf()).toEqual([
      {
        type: 'polygraph.assigned',
        payload: {
          v: 1,
          polygraphId: expect.any(String),
          attemptNo: 1,
          hrUserId: users.hr.id,
          recipientUserIds: [users.hr.id],
        },
      },
    ]);
    const [audit] = await db.admin<
      { entity: string; before: unknown; after: unknown; details: unknown }[]
    >`select entity_type as entity, before, after, details from app.audit_log
      where action = 'polygraph.assigned' order by id desc limit 1`;
    expect(audit).toEqual({
      entity: 'polygraph',
      before: null,
      after: null,
      details: { attemptNo: 1, fields: ['hr_user_id'] },
    });
    expect(
      await db.admin`select entity_type as type, kind from app.change_feed
        where entity_id = ${app.id}`,
    ).toEqual([{ type: 'application', kind: 'polygraph_changed' }]);
  });

  it('gives the taking HR no addressee and refuses a second take', async () => {
    await take(users.hr);
    expect((await eventsOf())[0]!.payload).not.toHaveProperty(
      'recipientUserIds',
    );
    await expect(take(users.hr2, { expectedVersion: 2 })).rejects.toMatchObject(
      { code: 'STALE_STATE' },
    );
  });

  it('forbids HR to name another person', async () => {
    await expect(
      take(users.hr, { hrUserId: users.hr2.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('gives one answer for every person who cannot be chosen', async () => {
    const inactive = await addUser(db, 'HR', app.verticalId);
    await db.admin`update app.app_user set is_active = false, deactivated_at = now() where id = ${inactive.id}`;
    const invited = await addUser(db, 'HR', app.verticalId);
    await db.admin`update app.app_user set activated_at = null where id = ${invited.id}`;
    for (const hrUserId of [
      randomUUID(),
      inactive.id,
      invited.id,
      users.foreignHr.id,
      users.owner.id,
      users.admin.id,
    ])
      expect(await fieldError(take(users.headHr, { hrUserId }))).toEqual([
        { path: 'body.hrUserId', code: 'not_eligible' },
      ]);
    expect(await attempt()).toMatchObject({ status: 'UNASSIGNED' });
  });

  it('refuses the same person and keeps the status on a reassignment', async () => {
    await reset({ status: 'SCHEDULED', hr: users.hr, scheduledAt: FUTURE });
    expect(
      await fieldError(take(users.headHr, { hrUserId: users.hr.id })),
    ).toEqual([{ path: 'body.hrUserId', code: 'nothing_changed' }]);
    await take(users.headHr, { hrUserId: users.headHr.id });
    expect(await attempt()).toMatchObject({
      status: 'SCHEDULED',
      hrUserId: users.headHr.id,
      city: CITY,
    });
  });

  it('does not reassign an attempt that waits for review', async () => {
    await reset({
      status: 'PENDING_REVIEW',
      hr: users.hr,
      scheduledAt: FUTURE,
    });
    await expect(
      take(users.headHr, { hrUserId: users.hr2.id }),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it('lists the eligible people for Admin and Head HR only', async () => {
    const listed = await listPolygraphAssignees(as(users.headHr), app.id);
    const ids = listed.items.map((item) => item.id);
    expect(ids).toEqual(
      expect.arrayContaining([users.hr.id, users.hr2.id, users.headHr.id]),
    );
    for (const out of [users.owner, users.foreignHr, users.admin])
      expect(ids).not.toContain(out.id);
    for (const actor of ['hr', 'head', 'owner', 'lead'] as const)
      await expect(
        listPolygraphAssignees(as(users[actor]), app.id),
      ).rejects.toBeInstanceOf(ForbiddenError);
    for (const actor of ['finance', 'foreignHeadHr'] as const)
      await expect(
        listPolygraphAssignees(as(users[actor]), app.id),
      ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('schedule, new date and no-show [POLY-02, D248]', () => {
  beforeEach(() => reset({ status: 'ASSIGNED', hr: users.hr }));

  it('stores the session and tells the owner without the address', async () => {
    await plan(users.hr);
    expect(await attempt()).toMatchObject({
      status: 'SCHEDULED',
      city: CITY,
      address: ADDRESS,
      directions: null,
      rescheduledAt: null,
    });
    await plan(users.hr, { expectedVersion: 2, scheduledAt: LATER });
    expect((await attempt()).rescheduledAt).not.toBeNull();
    const events = await eventsOf();
    expect(events.map((event) => event.type)).toEqual([
      'polygraph.scheduled',
      'polygraph.rescheduled',
    ]);
    expect(events[1]!.payload).toEqual({
      v: 1,
      polygraphId: expect.any(String),
      attemptNo: 1,
      scheduledAt: '2027-01-15T12:00:00.000Z',
      previousAt: '2027-01-14T09:00:00.000Z',
      recipientUserIds: [users.owner.id],
    });
    expect(JSON.stringify(events)).not.toContain(ADDRESS);
    const audit = await db.admin`select details from app.audit_log
      where action = 'polygraph.rescheduled' order by id desc limit 1`;
    expect(audit).toEqual([
      { details: { attemptNo: 1, fields: ['scheduled_at'] } },
    ]);
  });

  it('copies «Як знайти» only while city and address match the place', async () => {
    const [place] = await db.admin<{ id: string }[]>`
      insert into app.polygraph_location (name, city, address, directions, is_active)
      values (${randomUUID()}, ${CITY}, ${ADDRESS}, 'Другий поверх', true) returning id`;
    await plan(users.hr, { locationId: place!.id });
    expect(await attempt()).toMatchObject({
      locationId: place!.id,
      directions: 'Другий поверх',
    });
    await plan(users.hr, {
      expectedVersion: 2,
      locationId: place!.id,
      address: 'вул. Інша, 1',
    });
    expect((await attempt()).directions).toBeNull();
    expect(
      await fieldError(
        plan(users.hr, { expectedVersion: 3, locationId: randomUUID() }),
      ),
    ).toEqual([{ path: 'body.locationId', code: 'not_eligible' }]);
  });

  it('refuses a switched-off place but moves a session that already has it', async () => {
    const [place] = await db.admin<{ id: string }[]>`
      insert into app.polygraph_location (name, city, address, directions, is_active)
      values (${randomUUID()}, ${CITY}, ${ADDRESS}, 'Другий поверх', false) returning id`;
    const chosen = { locationId: place!.id };
    expect(await fieldError(plan(users.hr, chosen))).toEqual([
      { path: 'body.locationId', code: 'not_eligible' },
    ]);
    expect((await attempt()).status).toBe('ASSIGNED');
    await db.admin`update app.polygraph_location set is_active = true
      where id = ${place!.id}`;
    await plan(users.hr, chosen);
    await db.admin`update app.polygraph_location set is_active = false
      where id = ${place!.id}`;
    await plan(users.hr, {
      ...chosen,
      expectedVersion: 2,
      scheduledAt: LATER,
    });
    expect(await attempt()).toMatchObject({
      status: 'SCHEDULED',
      locationId: place!.id,
    });
  });

  it('refuses a past time, no change, no HR and a started session', async () => {
    expect(
      await fieldError(
        plan(users.hr, { scheduledAt: '2020-01-01T10:00:00+02:00' }),
      ),
    ).toEqual([{ path: 'body.scheduledAt', code: 'time_in_past' }]);
    await plan(users.hr);
    expect(await fieldError(plan(users.hr, { expectedVersion: 2 }))).toEqual([
      { path: 'body.scheduledAt', code: 'nothing_changed' },
    ]);
    await expect(
      plan(
        users.hr,
        { expectedVersion: 2, scheduledAt: LATER },
        randomUUID(),
        AFTER_START,
      ),
    ).rejects.toMatchObject({ code: 'POLYGRAPH_STARTED' });
    await reset();
    await expect(plan(users.hr)).rejects.toMatchObject({
      code: 'POLYGRAPH_NOT_ASSIGNED',
    });
  });

  it('records a no-show only after the start and allows a new date', async () => {
    await plan(users.hr);
    const start = Date.parse(FUTURE);
    await expect(
      missed(users.hr, 2, randomUUID(), new Date(start - 60_000)),
    ).rejects.toMatchObject({ code: 'POLYGRAPH_NOT_STARTED' });
    await missed(users.hr, 2, randomUUID(), new Date(start));
    expect(await attempt()).toMatchObject({
      status: 'NO_SHOW',
      noShowComment: NOTE,
    });
    const last = (await eventsOf()).at(-1)!;
    expect(last.type).toBe('polygraph.no_show');
    expect(JSON.stringify(last.payload)).not.toContain(NOTE);
    expect(last.payload.recipientUserIds).toEqual(
      expect.arrayContaining([users.owner.id, users.headHr.id]),
    );
    expect(last.payload.recipientUserIds).not.toContain(users.hr.id);
    await plan(users.hr, { expectedVersion: 3, scheduledAt: LATER });
    expect(await attempt()).toMatchObject({
      status: 'SCHEDULED',
      noShowComment: NOTE,
    });
  });
});

describe('vacancy status and removed objects [D240]', () => {
  const vacancy = async (status: string) => {
    await db.admin`alter table app.vacancy disable trigger user`;
    await db.admin`update app.vacancy set status = ${status},
      closed_at = case when ${status} in ('FILLED','CANCELLED') then ${FIXED_CLOCK_ISO}::timestamptz end,
      cancelled_at = case when ${status} = 'CANCELLED' then ${FIXED_CLOCK_ISO}::timestamptz end
      where id = ${app.vacancyId}`;
    await db.admin`alter table app.vacancy enable trigger user`;
  };
  let original: string;
  beforeAll(async () => {
    const [row] = await db.admin<{ status: string }[]>`
      select status from app.vacancy where id = ${app.vacancyId}`;
    original = row!.status;
  });

  it('applies the status table', async () => {
    await vacancy('ON_HOLD');
    await expect(take(users.headHr)).rejects.toMatchObject({
      code: 'VACANCY_ON_HOLD',
    });
    await reset({ status: 'SCHEDULED', hr: users.hr, scheduledAt: FUTURE });
    await plan(users.hr, { scheduledAt: LATER });
    await vacancy('FILLED');
    await reset({ status: 'ASSIGNED', hr: users.hr });
    await expect(plan(users.hr)).rejects.toMatchObject({
      code: 'VACANCY_NOT_OPEN',
    });
    await vacancy('CANCELLED');
    await reset({ status: 'SCHEDULED', hr: users.hr, scheduledAt: FUTURE });
    await expect(plan(users.hr, { scheduledAt: LATER })).rejects.toMatchObject({
      code: 'VACANCY_NOT_OPEN',
    });
    await take(users.headHr, { hrUserId: users.hr2.id });
    await missed(users.hr, 2);
    await vacancy(original);
  });

  it.each([
    [
      'deleted candidate',
      'candidate',
      "deleted_at = now(), deleted_by = owner_id, delete_reason = 'тест'",
      'deleted_at = null, deleted_by = null, delete_reason = null',
    ],
    [
      'merged candidate',
      'candidate',
      'merged_into_id = (select id from app.candidate where id <> x.id order by id limit 1)',
      'merged_into_id = null',
    ],
    [
      'deleted vacancy',
      'vacancy',
      "deleted_at = now(), deleted_by = created_by, delete_reason = 'тест'",
      'deleted_at = null, deleted_by = null, delete_reason = null',
    ],
  ])('answers 404 for a %s', async (_, table, remove, restore) => {
    const id = table === 'candidate' ? app.candidateId : app.vacancyId;
    const set = (change: string) =>
      db.admin.unsafe(
        `update app.${table} as x set ${change} where x.id = '${id}'`,
      );
    const key = randomUUID();
    await take(users.headHr, { hrUserId: users.hr.id }, key);
    await set(remove);
    try {
      for (const run of [
        () => take(users.headHr, { hrUserId: users.hr.id }, key),
        () => plan(users.headHr, { expectedVersion: 2 }),
        () => listPolygraphAssignees(as(users.headHr), app.id),
      ])
        await expect(run()).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      await set(restore);
    }
  });
});

describe('versions, replay and the write limit [POLY-01]', () => {
  it('refuses a stale version', async () => {
    await expect(take(users.hr, { expectedVersion: 7 })).rejects.toMatchObject({
      code: 'STALE_STATE',
    });
  });

  it('replays one key once and refuses it with another body', async () => {
    const key = randomUUID();
    const first = await take(users.headHr, { hrUserId: users.hr.id }, key);
    const again = await take(users.headHr, { hrUserId: users.hr.id }, key);
    expect(again).toEqual(first);
    expect(await eventsOf()).toHaveLength(1);
    await expect(
      take(users.headHr, { hrUserId: users.hr2.id }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('separates keys by route and stores a keyed hash', async () => {
    const key = randomUUID();
    await take(users.hr, {}, key);
    await plan(users.hr, { expectedVersion: 2 }, key);
    const rows = await db.admin<{ operation: string; hash: string }[]>`
      select operation, request_hash as hash from app.idempotency_key
      where key = ${key} order by operation`;
    expect(rows.map((row) => row.operation)).toEqual([
      'polygraph.assign',
      'polygraph.schedule',
    ]);
    const { requestHash } = await import('../../server/security/idempotency');
    expect(rows[0]!.hash).not.toBe(
      requestHash({
        applicationId: app.id,
        expectedVersion: 1,
        hrUserId: users.hr.id,
      }),
    );
  });

  it('answers 429 after the per-user write limit', async () => {
    const limited = await addUser(db, 'HR', app.verticalId);
    const ctx = as(limited);
    const send = () =>
      assignPolygraph(
        ctx,
        app.id,
        { expectedVersion: 9, hrUserId: limited.id },
        randomUUID(),
      );
    for (let i = 0; i < CANDIDATE_WRITE_RATE_LIMIT.perUser; i++)
      await expect(send()).rejects.toBeInstanceOf(ConflictError);
    await expect(send()).rejects.toBeInstanceOf(RateLimitedError);
  });
});

async function oneWinner(...writes: (() => Promise<unknown>)[]) {
  const results = await Promise.allSettled(writes.map((write) => write()));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const [lost] = results.filter((r) => r.status === 'rejected');
  expect((lost as PromiseRejectedResult).reason).toMatchObject({
    code: 'STALE_STATE',
  });
}

describe('concurrency [ADR-028 §5]', () => {
  const ROUNDS = 4;

  it('lets one of two HRs take the attempt', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await reset();
      await oneWinner(
        () => take(users.hr),
        () => take(users.hr2),
      );
    }
  });

  it('lets one of two schedules win', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await reset({ status: 'ASSIGNED', hr: users.hr });
      await oneWinner(
        () => plan(users.hr),
        () => plan(users.hr2, { scheduledAt: LATER }),
      );
    }
  });

  it('lets one of an assignment and a rejection win', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await reset();
      const writes = [
        () => take(users.hr),
        () =>
          rejectApplication(
            as(users.headHr),
            app.id,
            { expectedVersion: 1, reasonCode: 'DUPLICATE' },
            randomUUID(),
          ),
      ];
      if (round % 2) writes.reverse();
      await oneWinner(...writes);
    }
  });
});

const VOLATILE = new Set(['version', 'lastActivityAt', 'updatedAt']);
const stable = (value: unknown) =>
  JSON.stringify(value, (key, member) =>
    VOLATILE.has(key) ? undefined : member,
  );

describe('no new exposure outside the command [D242, HIST-02]', () => {
  it('changes only approved scoped projections across existing read surfaces', async () => {
    const at = new Date(START + 86_400_000);
    const readers = ['admin', 'head', 'owner', 'lead', 'headHr', 'hr'] as const;
    const snapshot = async (changed: boolean) => {
      const seen: string[] = [];
      for (const actor of readers) {
        const user = users[actor];
        const ctx = () => ({
          ...as(user, at),
          auth: buildAuthContext({
            userId: user.id as UserId,
            roles: user.roles,
            aal: 'aal2',
            timezone: 'Europe/Kyiv',
          }),
          db: drizzle(db.runtime, { schema }),
        });
        const neutral = {
          state: changed ? 'NEEDS_NEW_TIME' : 'UNASSIGNED',
          scheduledAt: changed ? new Date(FUTURE).toISOString() : null,
        };
        const reads = [
          async () => {
            const card = await getCandidateCard(ctx(), app.candidateId);
            expect(
              card.applications.find((item) => item.id === app.id)?.polygraph,
            ).toEqual(neutral);
            return {
              ...card,
              applications: card.applications.map((item) => {
                if (item.id !== app.id) return item;
                const { polygraph, ...unchanged } = item;
                void polygraph;
                return unchanged;
              }),
            };
          },
          async () => {
            const { polygraph, polygraphDetails, ...unchanged } =
              await getApplication(ctx(), app.id);
            expect(polygraph).toEqual(neutral);
            const restricted = ['admin', 'headHr', 'hr'].includes(actor);
            const latest = {
              ...neutral,
              hrName: changed ? 'Учасник hr' : null,
              city: changed ? CITY : null,
              address: changed ? ADDRESS : null,
              directions: null,
              ...(restricted
                ? {
                    id: expect.any(String),
                    attemptNo: 1,
                    status: changed ? 'NO_SHOW' : 'UNASSIGNED',
                    hrUserId: changed ? users.hr.id : null,
                    noShowComment: changed ? NOTE : null,
                    reviewComment: null,
                    reviewedAt: null,
                    reviewedBy: null,
                    revisions: [],
                  }
                : {}),
            };
            expect(polygraphDetails).toEqual({
              latest,
              ...(restricted ? { attempts: [latest] } : {}),
              actions:
                actor === 'admin' || actor === 'headHr'
                  ? changed
                    ? ['ASSIGN', 'SCHEDULE']
                    : ['ASSIGN']
                  : actor === 'hr'
                    ? changed
                      ? ['SCHEDULE']
                      : ['TAKE']
                    : [],
            });
            return unchanged;
          },
          async () => {
            const board = await listApplicationBoard(ctx(), {
              verticalId: app.verticalId,
              mine: false,
            });
            const card = board.columns
              .flatMap((column) => column.items)
              .find((item) => item.id === app.id);
            expect(card?.polygraph).toEqual({
              state: changed ? 'NEEDS_NEW_TIME' : 'UNASSIGNED',
              scheduledAt: changed ? new Date(FUTURE).toISOString() : null,
            });
            return {
              ...board,
              columns: board.columns.map((column) => ({
                ...column,
                items: column.items.map((item) => {
                  if (item.id !== app.id) return item;
                  const { polygraph, ...unchanged } = item;
                  void polygraph;
                  return unchanged;
                }),
              })),
            };
          },
          async () => {
            const history = await getCandidateHistory(ctx(), app.candidateId, {
              filter: 'all',
            });
            const expectedTypes = [
              'polygraph.assigned',
              'polygraph.scheduled',
              'polygraph.no_show',
            ];
            const isApproved = (item: (typeof history.items)[number]) =>
              item.applicationId === app.id &&
              expectedTypes.includes(item.type);
            const events = history.items.filter(isApproved);
            expect(events.map((item) => item.type).sort()).toEqual(
              changed ? [...expectedTypes].sort() : [],
            );
            for (const event of events) {
              const assigned = event.type === 'polygraph.assigned';
              expect(event).toEqual({
                id: expect.stringMatching(/^[1-9]\d*$/),
                occurredAt: expect.any(String),
                actor: {
                  id: assigned ? users.headHr.id : users.hr.id,
                  fullName: assigned ? 'Учасник headHr' : 'Учасник hr',
                  isActive: true,
                },
                applicationId: app.id,
                type: event.type,
                data: {
                  attemptNo: 1,
                  ...(event.type === 'polygraph.scheduled'
                    ? { scheduledAt: new Date(FUTURE).toISOString() }
                    : {}),
                },
              });
            }
            return {
              ...history,
              items: history.items.filter((item) => !isApproved(item)),
            };
          },
          async () => {
            const calendar = await listCalendar(ctx(), {
              from: '2027-01-01',
              to: '2027-01-31',
            });
            const isSession = (item: (typeof calendar.items)[number]) =>
              item.kind === 'POLYGRAPH' && item.applicationId === app.id;
            const sessions = calendar.items.filter(isSession);
            expect(sessions).toHaveLength(changed ? 1 : 0);
            const [facts] = await db.admin`select c.full_name as candidate,
                v.id as vacancy_id, v.title, v.work_format, x.name as vertical
              from app.application a
              join app.candidate c on c.id = a.candidate_id
              join app.vacancy v on v.id = a.vacancy_id
              join app.vertical x on x.id = a.vertical_id
              where a.id = ${app.id}`;
            const heads = await db.admin`select u.id, u.full_name
              from app.user_role r join app.app_user u on u.id = r.user_id
              where r.role = 'HEAD_HR' and r.vertical_id = ${app.verticalId}
                and u.is_active and u.activated_at is not null
              order by u.full_name, u.id`;
            for (const session of sessions)
              expect(session).toEqual({
                polygraphId: expect.any(String),
                applicationId: app.id,
                candidateId: app.candidateId,
                candidateName: facts!.candidate,
                kind: 'POLYGRAPH',
                status: 'NO_SHOW_CANDIDATE',
                reschedulePending: false,
                startsAt: new Date(FUTURE).toISOString(),
                durationMinutes: 60,
                meetUrl: null,
                recruiterSummary: null,
                place: `${CITY}, ${ADDRESS}`,
                vacancy: {
                  id: facts!.vacancy_id,
                  title: facts!.title,
                  workFormat: facts!.work_format,
                },
                vertical: { id: app.verticalId, name: facts!.vertical },
                participants: [
                  {
                    userId: users.hr.id,
                    name: 'Учасник hr',
                    role: 'HR',
                    organiser: false,
                  },
                  ...heads.map((head) => ({
                    userId: head.id as string,
                    name: head.full_name as string,
                    role: 'HEAD_HR',
                    organiser: false,
                  })),
                ],
              });
            return {
              ...calendar,
              items: calendar.items.filter((item) => !isSession(item)),
            };
          },
          async () => {
            const tasks = await listMyTasks(ctx());
            const own = applicationTasks(tasks.items).filter(
              (item) =>
                item.applicationId === app.id &&
                item.kind.startsWith('POLYGRAPH_'),
            );
            const waiting = changed
              ? actor === 'hr' && 'POLYGRAPH_RESCHEDULE'
              : actor === 'headHr' && 'POLYGRAPH_ASSIGN';
            expect(own.map((item) => item.kind)).toEqual(
              waiting ? [waiting] : [],
            );
            return {
              items: tasks.items.filter(
                (item) => !(own as readonly unknown[]).includes(item),
              ),
              total: tasks.total - own.length,
            };
          },
        ];
        for (const read of reads)
          seen.push(
            await read().then(stable, (error: Error) => {
              if (
                !(error instanceof ForbiddenError) &&
                !(error instanceof NotFoundError)
              )
                throw error;
              return error.constructor.name;
            }),
          );
      }
      return seen;
    };
    await db.admin`update app.application set stage_entered_at = ${FIXED_CLOCK_ISO},
      last_activity_at = ${FIXED_CLOCK_ISO} where id = ${app.id}`;
    const before = await snapshot(false);
    const adminReads = before.slice(0, before.length / readers.length);
    for (const page of adminReads) expect(page.startsWith('{')).toBe(true);
    await take(users.headHr, { hrUserId: users.hr.id });
    await plan(users.hr, { expectedVersion: 2 });
    await missed(users.hr, 3);
    const after = await snapshot(true);
    expect(after.join()).not.toContain(ADDRESS);
    expect(after.join()).not.toContain(CITY);
    expect(after.join()).not.toContain(NOTE);
    expect(after).toEqual(before);
  });
});
