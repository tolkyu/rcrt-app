import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import {
  OPEN_POLYGRAPH_STATUSES,
  POLYGRAPH_STATUSES,
} from '../../lib/polygraph-options';
import { assignPolygraphSchema } from '../../lib/schemas/polygraph';
import type { BuiltinRole } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import {
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
} from '../../server/http/errors';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { rejectApplication } from '../../server/services/application-close';
import { passTlInterview } from '../../server/services/application-interview-result';
import { moveApplicationBack } from '../../server/services/application-move-back';
import { undoApplicationClose } from '../../server/services/application-undo';
import type { AuthDependencies } from '../../server/services/auth/deps';
import {
  completeUpload,
  createUploadIntent,
} from '../../server/services/candidate-file';
import { assignPolygraph } from '../../server/services/polygraph-assign';
import { listOpenPolygraphsOfUser } from '../../server/services/polygraph-open-work';
import { recordPolygraphResult } from '../../server/services/polygraph-result';
import { returnPolygraphResult } from '../../server/services/polygraph-return';
import { deactivateUser } from '../../server/services/user-activation';
import { updateUserRoles } from '../../server/services/user-roles';
import { FakeFileStorage } from '../support/file-storage-fake';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const deps = {
  admin: () => ({ setBanned: async () => true }),
} as unknown as AuthDependencies;

const START = Date.parse(FIXED_CLOCK_ISO);
const SESSION = '2026-01-14T09:00:00Z';
const CITY = 'Тестове місто';
const ADDRESS = 'вул. Перевірочна, 7';
const CLOSED_STATUSES = POLYGRAPH_STATUSES.filter(
  (status) => !(OPEN_POLYGRAPH_STATUSES as readonly string[]).includes(status),
);
const HELD_STATUSES = OPEN_POLYGRAPH_STATUSES.filter(
  (status) => status !== 'UNASSIGNED',
);

type Held = (typeof HELD_STATUSES)[number];

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let storage: FakeFileStorage;
let app: App;
let foreign: App;
let admin: User;
let headHr: User;
let foreignHeadHr: User;
let hr: User;
let next: User;

let tick = 0;
const as = (user: User) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(new Date(START + ++tick * 120_000)),
});

async function person(...roles: [BuiltinRole, string | null][]): Promise<User> {
  const [[role, verticalId], ...rest] = roles as [
    [BuiltinRole, string | null],
    ...[BuiltinRole, string | null][],
  ];
  const user = await addUser(db, role, verticalId);
  await db.admin`update app.app_user set auth_user_id = null
    where id = ${user.id}`;
  for (const [extraRole, extraVertical] of rest) {
    await db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${user.id}, ${extraRole}, ${extraVertical})`;
    user.roles.push({ role: extraRole, verticalId: extraVertical });
  }
  return user;
}

async function seedAttempt(
  target: App,
  status: string,
  holder: User | null = hr,
) {
  await db.admin`delete from app.polygraph_result where polygraph_id in
    (select id from app.polygraph where application_id = ${target.id})`;
  await db.admin`delete from app.polygraph where application_id = ${target.id}`;
  const placed = !['UNASSIGNED', 'ASSIGNED'].includes(status);
  await db.admin`insert into app.polygraph
    (application_id, attempt_no, status, hr_user_id, city, address,
      scheduled_at, cancelled_at)
    values (${target.id}, 1, ${status},
      ${status === 'UNASSIGNED' ? null : (holder?.id ?? null)},
      ${placed ? CITY : null}, ${placed ? ADDRESS : null},
      ${placed ? SESSION : null},
      ${status === 'CANCELLED' ? FIXED_CLOCK_ISO : null})`;
  await db.admin`update app.application set stage = 'POLYGRAPH',
    max_stage_reached = 5, version = 1, closed_at = null, closed_by = null,
    closed_from_stage = null, closed_reason_code = null, deleted_at = null,
    deleted_by = null, delete_reason = null where id = ${target.id}`;
  await recountStageCounts(drizzle(db.runtime, { schema }));
}

const clearAttempts = async () => {
  for (const target of [app, foreign]) {
    await db.admin`delete from app.polygraph_result where polygraph_id in
      (select id from app.polygraph where application_id = ${target.id})`;
    await db.admin`delete from app.polygraph where application_id = ${target.id}`;
  }
};

async function setVacancy(status: string) {
  await db.admin`alter table app.vacancy disable trigger user`;
  await db.admin`update app.vacancy set status = ${status},
    closed_at = case when ${status} in ('FILLED','CANCELLED') then ${FIXED_CLOCK_ISO}::timestamptz end,
    cancelled_at = case when ${status} = 'CANCELLED' then ${FIXED_CLOCK_ISO}::timestamptz end
    where id = ${app.vacancyId}`;
  await db.admin`alter table app.vacancy enable trigger user`;
}

const versionOf = async (id: string) =>
  (
    await db.admin<{ version: number }[]>`
      select version from app.app_user where id = ${id}`
  )[0]!.version;

const applicationVersion = async (id: string = app.id) =>
  (
    await db.admin<{ version: number }[]>`
      select version from app.application where id = ${id}`
  )[0]!.version;

const attempt = async (id: string = app.id) =>
  (
    await db.admin`select status, hr_user_id as "hrUserId", city, address,
      scheduled_at as "scheduledAt" from app.polygraph
      where application_id = ${id}`
  )[0]!;

const results = () =>
  db.admin`select revision_no, outcome, comment, file_id, recorded_by,
    returned_by, return_comment from app.polygraph_result r
    join app.polygraph p on p.id = r.polygraph_id
    where p.application_id = ${app.id} order by revision_no`;

const deactivate = async (user: User) =>
  deactivateUser(deps, as(admin), user.id, {
    expectedVersion: await versionOf(user.id),
    reason: '',
  });

const changeRoles = async (
  user: User,
  roles: { role: string; verticalId: string | null }[],
) =>
  updateUserRoles(as(admin), user.id, {
    roles,
    expectedVersion: await versionOf(user.id),
  });

const list = (caller: User, target: User, keepVerticalIds?: string[]) =>
  listOpenPolygraphsOfUser(as(caller), target.id, { keepVerticalIds });

const hand = async (
  caller: User,
  to: User,
  options: {
    target?: App;
    handover?: boolean;
    key?: string;
    version?: number;
  } = {},
) => {
  const target = options.target ?? app;
  return assignPolygraph(
    as(caller),
    target.id,
    assignPolygraphSchema.parse({
      expectedVersion: options.version ?? (await applicationVersion(target.id)),
      hrUserId: to.id,
      ...(options.handover === false ? {} : { handover: true }),
    }),
    options.key ?? randomUUID(),
  );
};

async function upload(user: User) {
  const bytes = new TextEncoder().encode('%PDF-1.7 conclusion');
  const { fileId } = await createUploadIntent(
    as(user),
    {
      purpose: 'polygraph',
      entityType: 'application',
      entityId: app.id,
      filename: 'a.pdf',
      size: bytes.length,
      mime: 'application/pdf',
    },
    storage,
  );
  const [file] = await db.admin<{ key: string }[]>`
    select storage_key as key from app.file_object where id = ${fileId}`;
  storage.put('polygraph', file!.key, bytes);
  await completeUpload(as(user), fileId, storage);
  return fileId;
}

async function record(user: User, fileId?: string) {
  return recordPolygraphResult(
    as(user),
    app.id,
    {
      expectedVersion: await applicationVersion(),
      outcome: 'PASS',
      comment: 'Висновок',
      ...(fileId ? { fileId } : {}),
    },
    randomUUID(),
  );
}

async function seedHeld(status: Held) {
  if (status !== 'PENDING_REVIEW' && status !== 'RESULT_RETURNED')
    return seedAttempt(app, status);
  await seedAttempt(app, 'SCHEDULED');
  await record(hr, await upload(hr));
  if (status === 'RESULT_RETURNED')
    await returnPolygraphResult(
      as(headHr),
      app.id,
      {
        expectedVersion: await applicationVersion(),
        comment: 'Виправте',
      },
      randomUUID(),
    );
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  storage = new FakeFileStorage();
  app = await pickApplication(db, 'POLYGRAPH');
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId}
    and exists (select 1 from app.application a where a.vertical_id = vertical.id
      and a.stage = 'IN_WORK' and a.deleted_at is null) order by id limit 1`;
  foreign = await pickApplication(db, 'IN_WORK', [app.id], vertical!.id);
  admin = await person(['ADMIN', null]);
  headHr = await person(['HEAD_HR', app.verticalId]);
  foreignHeadHr = await person(['HEAD_HR', foreign.verticalId]);
}, 300_000);
afterAll(() => db.drop());
beforeEach(async () => {
  await clearAttempts();
  await setVacancy('OPEN');
  hr = await person(['HR', app.verticalId]);
  next = await person(['HR', app.verticalId]);
});

describe('open polygraph blocks leaving [ROLE-06, D43]', () => {
  it.each(HELD_STATUSES)('blocks and lists a %s attempt', async (status) => {
    await seedAttempt(app, status);
    await expect(deactivate(hr)).rejects.toMatchObject({
      code: 'USER_HAS_OPEN_WORK',
    });
    await expect(changeRoles(hr, [])).rejects.toMatchObject({
      code: 'USER_HAS_OPEN_WORK',
    });
    const work = await list(admin, hr);
    expect(work.total).toBe(1);
    expect(work.items).toMatchObject([
      { applicationId: app.id, verticalId: app.verticalId },
    ]);
    expect(Object.keys(work.items[0]!).sort()).toEqual(
      [
        'applicationId',
        'candidateId',
        'candidateName',
        'vacancyId',
        'vacancyNumber',
        'vacancyTitle',
        'version',
        'verticalId',
        'verticalName',
      ].sort(),
    );
    const assignees = work.assignees.map((row) => row.userId);
    expect(assignees).toEqual(expect.arrayContaining([next.id, headHr.id]));
    expect(assignees).not.toContain(hr.id);
    expect(assignees).not.toContain(foreignHeadHr.id);
  });

  it.each(CLOSED_STATUSES)('ignores a %s attempt', async (status) => {
    await seedAttempt(app, status);
    expect((await list(admin, hr)).total).toBe(0);
    await expect(deactivate(hr)).resolves.toMatchObject({
      status: 'DEACTIVATED',
    });
  });

  it('ignores an attempt left on a closed or deleted application', async () => {
    await seedAttempt(app, 'ASSIGNED');
    await db.admin`update app.application set stage = 'REJECTED',
      closed_at = ${FIXED_CLOCK_ISO}, closed_by = ${admin.id},
      closed_from_stage = 'POLYGRAPH', closed_reason_code = 'OTHER'
      where id = ${app.id}`;
    expect((await list(admin, hr)).total).toBe(0);
    await seedAttempt(app, 'ASSIGNED');
    await db.admin`update app.application set deleted_at = ${FIXED_CLOCK_ISO},
      deleted_by = ${admin.id}, delete_reason = 'Дубль' where id = ${app.id}`;
    expect((await list(admin, hr)).total).toBe(0);
    await expect(changeRoles(hr, [])).resolves.toBeDefined();
  });

  it('counts each vertical apart on role removal', async () => {
    const both = await person(
      ['HR', app.verticalId],
      ['HR', foreign.verticalId],
    );
    await seedAttempt(app, 'ASSIGNED', both);
    await seedAttempt(foreign, 'SCHEDULED', both);
    const replacement = await person(
      ['HR', app.verticalId],
      ['HEAD_HR', app.verticalId],
      ['HR', foreign.verticalId],
    );
    const work = await list(admin, both);
    expect(work.total).toBe(2);
    expect(
      work.assignees
        .filter((person) => person.userId === replacement.id)
        .map(({ verticalId }) => verticalId),
    ).toEqual(work.items.map(({ verticalId }) => verticalId));
    expect(work.assignees.some((person) => person.userId === both.id)).toBe(
      false,
    );
    expect((await list(admin, both, [foreign.verticalId])).items).toMatchObject(
      [{ applicationId: app.id }],
    );
    expect((await list(headHr, both)).items).toMatchObject([
      { applicationId: app.id },
    ]);
    expect((await list(foreignHeadHr, both)).items).toMatchObject([
      { applicationId: foreign.id },
    ]);
    const keepForeign = [{ role: 'HR', verticalId: foreign.verticalId }];
    await expect(changeRoles(both, keepForeign)).rejects.toMatchObject({
      code: 'USER_HAS_OPEN_WORK',
    });
    await hand(headHr, next);
    await expect(changeRoles(both, keepForeign)).resolves.toBeDefined();
    await expect(deactivate(both)).rejects.toMatchObject({
      code: 'USER_HAS_OPEN_WORK',
    });
  });

  it.each([
    ['HEAD_HR', 'HR'],
    ['HR', 'HEAD_HR'],
  ] as const)(
    'lets %s go while %s still holds the attempt',
    async (removed, kept) => {
      const both = await person(
        [removed, app.verticalId],
        [kept, app.verticalId],
      );
      await seedAttempt(app, 'PENDING_REVIEW', both);
      await expect(
        changeRoles(both, [{ role: kept, verticalId: app.verticalId }]),
      ).resolves.toBeDefined();
    },
  );

  it('keeps a non-HR role removable and the HR role blocked', async () => {
    const mixed = await person(
      ['RECRUITER', app.verticalId],
      ['HR', app.verticalId],
    );
    await seedAttempt(app, 'NO_SHOW', mixed);
    await expect(
      changeRoles(mixed, [{ role: 'RECRUITER', verticalId: app.verticalId }]),
    ).rejects.toMatchObject({ code: 'USER_HAS_OPEN_WORK' });
    await expect(
      changeRoles(mixed, [{ role: 'HR', verticalId: app.verticalId }]),
    ).resolves.toBeDefined();
  });
});

describe('who may list and hand over [ADR-028 §6]', () => {
  it.each(['HEAD_RECRUITER', 'RECRUITER', 'TEAM_LEAD', 'HR'] as const)(
    'refuses %s',
    async (role) => {
      await seedAttempt(app, 'ASSIGNED');
      const caller = await person([role, app.verticalId]);
      await expect(list(caller, hr)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(hand(caller, next)).rejects.toBeInstanceOf(ForbiddenError);
      expect((await attempt()).hrUserId).toBe(hr.id);
    },
  );

  it('refuses Finance', async () => {
    await seedAttempt(app, 'ASSIGNED');
    const caller = await person(['FINANCE', null]);
    await expect(list(caller, hr)).rejects.toThrow();
    await expect(hand(caller, next)).rejects.toThrow();
    expect((await attempt()).hrUserId).toBe(hr.id);
  });

  it('gives a Head HR of another vertical nothing', async () => {
    await seedAttempt(app, 'ASSIGNED');
    expect(await list(foreignHeadHr, hr)).toMatchObject({
      total: 0,
      items: [],
      assignees: [],
    });
    await expect(hand(foreignHeadHr, next)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('answers 404 for an unknown user', async () => {
    await expect(
      list(admin, { id: randomUUID(), roles: [] }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('handover uses assign [ROLE-06, ADR-028 §4]', () => {
  it.each(HELD_STATUSES)(
    'moves a %s attempt and changes nothing else',
    async (status) => {
      await seedHeld(status);
      const before = await attempt();
      const stored = await results();
      await expect(hand(headHr, next)).resolves.toMatchObject({
        stage: 'POLYGRAPH',
      });
      expect(await attempt()).toEqual({ ...before, hrUserId: next.id });
      expect(await results()).toEqual(stored);
      await expect(deactivate(hr)).resolves.toMatchObject({
        status: 'DEACTIVATED',
      });
    },
  );

  it('refuses a waiting review outside the handover', async () => {
    await seedAttempt(app, 'PENDING_REVIEW');
    await expect(
      hand(headHr, next, { handover: false }),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it.each(['ON_HOLD', 'FILLED', 'CANCELLED'])(
    'works on a %s vacancy',
    async (status) => {
      await seedAttempt(app, 'PENDING_REVIEW');
      await setVacancy(status);
      await expect(hand(admin, next)).resolves.toBeDefined();
    },
  );

  it('refuses a person without the HR right in the vertical', async () => {
    await seedAttempt(app, 'ASSIGNED');
    const gone = await person(['HR', app.verticalId]);
    await deactivate(gone);
    const invalid = [
      gone,
      await person(['HR', foreign.verticalId]),
      await person(['RECRUITER', app.verticalId]),
    ];
    for (const target of invalid)
      await expect(hand(headHr, target)).rejects.toMatchObject({
        errors: [{ path: 'body.hrUserId', code: 'not_eligible' }],
      });
    expect((await attempt()).hrUserId).toBe(hr.id);
  });

  it('writes one event and audit row per attempt and replays', async () => {
    const both = await person(
      ['HR', app.verticalId],
      ['HR', foreign.verticalId],
    );
    const foreignNext = await person(['HR', foreign.verticalId]);
    await seedAttempt(app, 'PENDING_REVIEW', both);
    await seedAttempt(foreign, 'ASSIGNED', both);
    const key = randomUUID();
    const first = await hand(admin, next, { key, version: 1 });
    await hand(admin, foreignNext, { target: foreign });
    await expect(hand(admin, next, { key, version: 1 })).resolves.toEqual(
      first,
    );
    for (const [target, holder] of [
      [app, next],
      [foreign, foreignNext],
    ] as const) {
      const [row] = await db.admin<{ id: string }[]>`
        select id from app.polygraph where application_id = ${target.id}`;
      const events = await db.admin`select type, payload from app.entity_event
        where subject_id = ${row!.id} order by id`;
      expect(events).toMatchObject([
        {
          type: 'polygraph.assigned',
          payload: { hrUserId: holder.id, recipientUserIds: [holder.id] },
        },
      ]);
      const audits = await db.admin`select action, actor_id as "actorId"
        from app.audit_log where entity_id = ${row!.id} order by id`;
      expect(audits).toEqual([
        { action: 'polygraph.assigned', actorId: admin.id },
      ]);
    }
  });
});

describe('races have one outcome [ADR-028 §5]', () => {
  const ROUNDS = 4;

  it('between an assignment and the deactivation of the new person', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const target = await person(['HR', app.verticalId]);
      await seedAttempt(app, 'ASSIGNED');
      const [assigned, gone] = await Promise.allSettled([
        hand(headHr, target),
        deactivate(target),
      ]);
      expect([assigned.status, gone.status].sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect((await attempt()).hrUserId).toBe(
        assigned.status === 'fulfilled' ? target.id : hr.id,
      );
    }
  });

  it('between a corrected result and the deactivation of its author', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const author = await person(['HR', app.verticalId]);
      hr = author;
      await clearAttempts();
      await seedHeld('RESULT_RETURNED');
      const [saved, gone] = await Promise.allSettled([
        record(author),
        deactivate(author),
      ]);
      expect(saved.status).toBe('fulfilled');
      expect(gone).toMatchObject({
        status: 'rejected',
        reason: { code: 'USER_HAS_OPEN_WORK' },
      });
    }
  });

  it('between two handovers', async () => {
    const other = await person(['HR', app.verticalId]);
    for (let round = 0; round < ROUNDS; round++) {
      await seedAttempt(app, 'PENDING_REVIEW');
      const outcomes = await Promise.allSettled([
        hand(headHr, next, { version: 1 }),
        hand(admin, other, { version: 1 }),
      ]);
      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
      expect(outcomes.find((o) => o.status === 'rejected')).toMatchObject({
        reason: { code: 'STALE_STATE' },
      });
    }
  });
});

describe('reopening after the assigned HR leaves [ROLE-06, D251]', () => {
  it.each(['reject', 'move back'] as const)(
    'creates an unassigned attempt after %s and HR deactivation',
    async (path) => {
      await seedAttempt(app, 'ASSIGNED');
      const input = {
        expectedVersion: await applicationVersion(),
        comment: '????????? ?????????? ?????????',
      };
      if (path === 'reject')
        await rejectApplication(
          as(headHr),
          app.id,
          { ...input, reasonCode: 'OTHER' },
          randomUUID(),
        );
      else await moveApplicationBack(as(headHr), app.id, input, randomUUID());
      expect(await deactivate(hr)).toMatchObject({ status: 'DEACTIVATED' });

      const expectedVersion = await applicationVersion();
      if (path === 'reject')
        await undoApplicationClose(
          as(admin),
          app.id,
          { expectedVersion },
          randomUUID(),
        );
      else
        await passTlInterview(
          as(admin),
          app.id,
          { expectedVersion, feedback: '?????????? ????????' },
          randomUUID(),
        );

      const attempts = await db.admin`
        select attempt_no as "attemptNo", status, hr_user_id as "hrUserId"
        from app.polygraph where application_id = ${app.id} order by attempt_no`;
      expect(attempts).toEqual([
        { attemptNo: 1, status: 'CANCELLED', hrUserId: hr.id },
        { attemptNo: 2, status: 'UNASSIGNED', hrUserId: null },
      ]);
    },
  );
});
