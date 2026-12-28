import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HISTORY_FILTERS } from '../../lib/candidate-history';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { declineByTeamLeadSchema } from '../../lib/schemas/application';
import {
  reviewPolygraphSchema,
  returnPolygraphResultSchema,
} from '../../lib/schemas/polygraph';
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
import { runFilesCleanup } from '../../server/jobs/files-cleanup';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listApplicationBoard } from '../../server/services/application-board';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import { createApplication } from '../../server/services/application-create';
import { declineByTeamLead } from '../../server/services/application-tl-decision';
import { passTlInterview } from '../../server/services/application-interview-result';
import { moveApplicationBack } from '../../server/services/application-move-back';
import { getApplication } from '../../server/services/application-read';
import { undoApplicationClose } from '../../server/services/application-undo';
import { listCalendar } from '../../server/services/calendar';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  completeUpload,
  createUploadIntent,
} from '../../server/services/candidate-file';
import { issuePolygraphFileUrl } from '../../server/services/polygraph-file';
import { rejectAfterPolygraph } from '../../server/services/polygraph-reject';
import { recordPolygraphResult } from '../../server/services/polygraph-result';
import { retakePolygraph } from '../../server/services/polygraph-retake';
import { returnPolygraphResult } from '../../server/services/polygraph-return';
import { reviewPolygraph } from '../../server/services/polygraph-review';
import { listRejectionReasons } from '../../server/services/rejection-reasons';
import { listMyTasks } from '../../server/services/tasks';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { FakeFileStorage } from '../support/file-storage-fake';
import { rewound } from '../support/rewound';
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
let storage: FakeFileStorage;
let probe: ReturnType<typeof postgres>;
let pool: ReturnType<typeof postgres>;
let app: App;
let otherVerticalId: string;
let users: Record<Actor, User>;

const ACTORS = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'bystander',
  'lead',
  'headHr',
  'headHr2',
  'hr',
  'finance',
  'foreignHeadHr',
] as const;
type Actor = (typeof ACTORS)[number];

const ROLE_OF: Record<Actor, BuiltinRole> = {
  admin: 'ADMIN',
  head: 'HEAD_RECRUITER',
  owner: 'RECRUITER',
  sourcer: 'RECRUITER',
  bystander: 'RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  headHr2: 'HEAD_HR',
  hr: 'HR',
  finance: 'FINANCE',
  foreignHeadHr: 'HEAD_HR',
};

const START = Date.parse(FIXED_CLOCK_ISO);
const PAST = '2026-01-14T09:00:00Z';
const FUTURE = '2090-01-14T09:00:00Z';
const COMMENT = 'СЕКРЕТ-ЗАКРИТТЯ-8801';
const RESULT_NOTE = 'СЕКРЕТ-ВИСНОВОК-8802';
const MEET = 'https://meet.google.com/abc-defg-hij';
const HOUR = 3_600_000;
const OPEN = [
  'UNASSIGNED',
  'ASSIGNED',
  'SCHEDULED',
  'NO_SHOW',
  'PENDING_REVIEW',
  'RESULT_RETURNED',
] as const;

let tick = 0;
const nextTime = () => new Date(START + ++tick * 120_000);
const as = (user: User, at: Date = nextTime()) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(at),
});

async function vacancy(status: string) {
  await db.admin`alter table app.vacancy disable trigger user`;
  await db.admin`update app.vacancy set status = ${status},
    closed_at = case when ${status} in ('FILLED','CANCELLED') then ${FIXED_CLOCK_ISO}::timestamptz end,
    cancelled_at = case when ${status} = 'CANCELLED' then ${FIXED_CLOCK_ISO}::timestamptz end
    where id = ${app.vacancyId}`;
  await db.admin`alter table app.vacancy enable trigger user`;
}

interface Seed {
  readonly status?: string;
  readonly stage?: 'POLYGRAPH' | 'OFFER';
  readonly scheduledAt?: string;
  readonly hrUserId?: string;
  readonly locationId?: string | null;
}

async function clear() {
  await db.admin`delete from app.polygraph_result where polygraph_id in
    (select id from app.polygraph where application_id = ${app.id})`;
  await db.admin`delete from app.polygraph where application_id = ${app.id}`;
  await db.admin`delete from app.reschedule_request where application_id = ${app.id}`;
  await db.admin`delete from app.interview where application_id = ${app.id}`;
}

async function reset({
  status = 'PENDING_REVIEW',
  stage = 'POLYGRAPH',
  scheduledAt = PAST,
  hrUserId = users.hr.id,
  locationId = null,
}: Seed = {}) {
  await clear();
  const bare = status === 'UNASSIGNED';
  const planned = !bare && status !== 'ASSIGNED';
  const [attempt] = await db.admin<{ id: string }[]>`insert into app.polygraph
    (application_id, attempt_no, status, hr_user_id, location_id, city, address,
      directions, scheduled_at)
    values (${app.id}, 1, ${status}, ${bare ? null : hrUserId}, ${locationId},
      ${planned ? 'Тестове місто' : null},
      ${planned ? 'вул. Перевірочна, 7' : null},
      ${planned ? 'Другий поверх' : null},
      ${planned ? scheduledAt : null}) returning id`;
  if (
    ['PENDING_REVIEW', 'RESULT_RETURNED', 'PASSED', 'FAILED'].includes(status)
  ) {
    const fileId = randomUUID();
    await db.admin`insert into app.file_object
      (id, bucket, storage_key, vertical_id, owner_type, owner_id,
        original_filename, mime_type, size_bytes, uploaded_by, status,
        completed_at)
      values (${fileId}, 'polygraph', ${`${app.verticalId}/${fileId}`},
        ${app.verticalId}, 'polygraph', ${attempt!.id}, 'result.pdf',
        'application/pdf', 10, ${users.hr.id}, 'READY', now())`;
    const returned = status === 'RESULT_RETURNED';
    await db.admin`insert into app.polygraph_result
      (polygraph_id, revision_no, outcome, comment, file_id, recorded_by,
        recorded_at, returned_by, returned_at)
      values (${attempt!.id}, 1, 'PASS', ${RESULT_NOTE}, ${fileId},
        ${users.hr.id}, now(), ${returned ? users.headHr.id : null},
        ${returned ? FIXED_CLOCK_ISO : null})`;
  }
  await db.admin`insert into app.interview
    (application_id, kind, status, meet_url, scheduled_at, interviewer_id,
      created_by, completed_at, result)
    values (${app.id}, 'TL_INTERVIEW', 'COMPLETED', ${MEET},
      '2026-01-10T09:00:00Z', ${users.lead.id}, ${users.owner.id},
      '2026-01-10T10:00:00Z', 'PASS')`;
  await vacancy('OPEN');
  await rewound(
    db.admin,
    (tx) => tx`update app.application set stage = ${stage},
    max_stage_reached = ${stage === 'OFFER' ? 6 : 5}, version = 1,
    team_lead_id = ${users.lead.id}, tl_decision = 'ACCEPTED', closed_at = null,
    closed_by = null, closed_from_stage = null, closed_reason_code = null,
    handover_due_at = null, handover_at = null, routed = false
    where id = ${app.id}`,
  );
  await recountStageCounts(drizzle(db.runtime, { schema }));
}

const attempts = () =>
  db.admin<
    {
      id: string;
      attemptNo: number;
      status: string;
      hrUserId: string | null;
      locationId: string | null;
      city: string | null;
      address: string | null;
      directions: string | null;
      scheduledAt: Date | null;
      cancelledAt: Date | null;
    }[]
  >`select id, attempt_no as "attemptNo", status, hr_user_id as "hrUserId",
    location_id as "locationId", city, address, directions,
    scheduled_at as "scheduledAt", cancelled_at as "cancelledAt"
    from app.polygraph where application_id = ${app.id} order by attempt_no`;

const row = async () =>
  (
    await db.admin<
      { stage: string; version: number; closedAt: Date | null }[]
    >`select stage, version, closed_at as "closedAt" from app.application
      where id = ${app.id}`
  )[0]!;

const version = async () => (await row()).version;

const watermark = async () =>
  (
    await db.admin<{ id: string }[]>`
      select coalesce(max(id), 0)::text as id from app.entity_event`
  )[0]!.id;

const eventsSince = (id: string) =>
  db.admin<
    {
      type: string;
      payload: Record<string, unknown>;
      sensitivity: string;
    }[]
  >`select type, payload, sensitivity from app.entity_event
    where application_id = ${app.id} and id > ${id}::bigint order by id`;

const counters = async () => {
  const read = () =>
    db.admin<{ stage: string; count: number }[]>`
      select stage, count from app.vacancy_stage_count
      where vacancy_id = ${app.vacancyId} and count > 0 order by stage`;
  const before = await read();
  await recountStageCounts(drizzle(db.runtime, { schema }));
  expect(await read()).toEqual(before);
};

const reject = async (
  user: User,
  expectedVersion?: number,
  key: string = randomUUID(),
) =>
  rejectApplication(
    as(user),
    app.id,
    {
      expectedVersion: expectedVersion ?? (await version()),
      reasonCode: 'OTHER',
      comment: COMMENT,
    },
    key,
  );
const withdraw = async (user: User, expectedVersion?: number) =>
  withdrawApplication(
    as(user),
    app.id,
    { expectedVersion: expectedVersion ?? (await version()) },
    randomUUID(),
  );
const back = async (user: User, expectedVersion?: number) =>
  moveApplicationBack(
    as(user),
    app.id,
    {
      expectedVersion: expectedVersion ?? (await version()),
      comment: COMMENT,
    },
    randomUUID(),
  );
const undo = async (user: User, expectedVersion?: number) =>
  undoApplicationClose(
    as(user),
    app.id,
    {
      expectedVersion: expectedVersion ?? (await version()),
      comment: COMMENT,
    },
    randomUUID(),
  );
const review = async (user: User, expectedVersion?: number) =>
  reviewPolygraph(
    as(user),
    app.id,
    reviewPolygraphSchema.parse({
      expectedVersion: expectedVersion ?? (await version()),
      decision: 'CONFIRM',
    }),
    randomUUID(),
  );
const sendBack = async (user: User, expectedVersion?: number) =>
  returnPolygraphResult(
    as(user),
    app.id,
    returnPolygraphResultSchema.parse({
      expectedVersion: expectedVersion ?? (await version()),
      comment: 'ще раз',
    }),
    randomUUID(),
  );
const record = async (user: User, fileId?: string, expectedVersion?: number) =>
  recordPolygraphResult(
    as(user),
    app.id,
    {
      expectedVersion: expectedVersion ?? (await version()),
      outcome: 'PASS',
      comment: RESULT_NOTE,
      ...(fileId ? { fileId } : {}),
    },
    randomUUID(),
  );

async function whileLocked(
  calls: (() => Promise<unknown>)[],
  meanwhile: () => void,
) {
  const settled: Promise<PromiseSettledResult<unknown>>[] = [];
  await db.admin.begin(async (tx) => {
    await tx`select id from app.candidate where id = ${app.candidateId} for update`;
    for (const [index, call] of calls.entries()) {
      settled.push(Promise.allSettled([call()]).then(([result]) => result));
      await expect
        .poll(
          async () =>
            (
              await probe`select 1 from pg_stat_activity
                where datname = current_database() and state = 'active'
                  and wait_event_type = 'Lock'`
            ).length,
          { timeout: 10_000 },
        )
        .toBeGreaterThan(index);
    }
    meanwhile();
  });
  return Promise.all(settled);
}

const queued = (...calls: (() => Promise<unknown>)[]) =>
  whileLocked(calls, () => undefined);

const codeOf = (result: PromiseSettledResult<unknown>) =>
  result.status === 'fulfilled'
    ? 'OK'
    : (result.reason as { code: string }).code;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  probe = postgres(db.source.DATABASE_MIGRATION_URL, { max: 1 });
  pool = postgres(db.source.DATABASE_URL, {
    max: 4,
    prepare: false,
    onnotice: () => {},
  });
  context = candidateContextFactory(() => pool);
  app = await pickApplication(db, 'POLYGRAPH');
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  otherVerticalId = vertical!.id;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const role = ROLE_OF[actor];
    const verticalId =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? otherVerticalId
          : app.verticalId;
    made[actor] = await addUser(db, role, verticalId, `Учасник ${actor}`);
  }
  users = made;
  await db.admin`update app.application set owner_id = ${users.owner.id},
    sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
    where id = ${app.id}`;
  await db.admin`update app.vacancy set team_lead_id = ${users.lead.id}
    where id = ${app.vacancyId}`;
}, 300_000);
afterAll(async () => {
  await Promise.all([probe.end(), pool.end()]);
  await db.drop();
});
beforeEach(() => {
  storage = new FakeFileStorage();
});

const CLOSES = [
  { name: 'reject', actor: 'hr', run: reject, to: 'REJECTED' },
  { name: 'withdraw', actor: 'owner', run: withdraw, to: 'WITHDRAWN' },
  { name: 'move back', actor: 'headHr', run: back, to: 'TL_INTERVIEW' },
] as const;

describe.each(CLOSES)(
  '$name cancels the open attempt [ADR-028 §4, PIPE-06]',
  ({ actor, run, to }) => {
    it.each(OPEN)('cancels a %s attempt', async (status) => {
      await reset({ status });
      const from = await watermark();
      const [before] = await attempts();
      await run(users[actor]);
      expect(await row()).toMatchObject({ stage: to, version: 2 });
      const [after] = await attempts();
      expect(after).toMatchObject({ status: 'CANCELLED', id: before!.id });
      const events = await eventsSince(from);
      expect(events.map((event) => event.type).sort()).toEqual([
        'application.stage_changed',
        'polygraph.cancelled',
      ]);
      expect(
        events.find((event) => event.type === 'polygraph.cancelled'),
      ).toEqual({
        type: 'polygraph.cancelled',
        sensitivity: 'GENERAL',
        payload: { v: 1, polygraphId: before!.id, attemptNo: 1 },
      });
      const stageEvent = events.find(
        (event) => event.type === 'application.stage_changed',
      )!;
      const recipients = stageEvent.payload.recipientUserIds as string[];
      if (status === 'UNASSIGNED')
        expect(recipients).not.toContain(users.hr.id);
      else if (actor !== 'hr') expect(recipients).toContain(users.hr.id);
      const [audit] = await db.admin`select before, after, details
        from app.audit_log where action = 'polygraph.cancelled'
        order by id desc limit 1`;
      expect(audit).toEqual({
        before: null,
        after: null,
        details: { attemptNo: 1, fields: ['status', 'cancelled_at'] },
      });
      const { closedAt } = await row();
      if (closedAt) expect(after!.cancelledAt).toEqual(closedAt);
      await counters();
      const [{ count }] = await db.admin<[{ count: number }]>`
        select count(*)::int as count from app.polygraph_result r
        join app.polygraph p on p.id = r.polygraph_id
        where p.application_id = ${app.id}`;
      expect(count).toBe(
        ['PENDING_REVIEW', 'RESULT_RETURNED'].includes(status) ? 1 : 0,
      );
    });
  },
);

describe('closes around a finished attempt and a replay', () => {
  it('leaves a decided attempt as it is', async () => {
    await reset({ status: 'FAILED' });
    const before = await attempts();
    await reject(users.head);
    expect(await attempts()).toEqual(before);
  });

  it('cancels once when the reject is replayed', async () => {
    await reset();
    const key = randomUUID();
    const first = await reject(users.hr, 1, key);
    const from = await watermark();
    expect(await reject(users.hr, 1, key)).toEqual(first);
    expect(await eventsSince(from)).toEqual([]);
  });

  it.each([reject, withdraw, back])(
    'keeps the attempt when the close is refused',
    async (run) => {
      await reset();
      await expect(run(users.head, 7)).rejects.toMatchObject({
        code: 'STALE_STATE',
      });
      expect(await attempts()).toMatchObject([{ status: 'PENDING_REVIEW' }]);
    },
  );
});

describe('the old result after a move back [ADR-028 §4, D251]', () => {
  it('cannot be confirmed, returned, retaken, changed or used for a reject', async () => {
    await reset();
    await back(users.headHr);
    await passTlInterview(
      as(users.head),
      app.id,
      { expectedVersion: 2, feedback: 'Добре' },
      randomUUID(),
    );
    expect(await attempts()).toMatchObject([
      { attemptNo: 1, status: 'CANCELLED' },
      { attemptNo: 2, status: 'UNASSIGNED', hrUserId: null },
    ]);
    const expectedVersion = await version();
    for (const call of [
      () => review(users.headHr),
      () => sendBack(users.headHr),
      () =>
        retakePolygraph(
          as(users.headHr),
          app.id,
          { expectedVersion, hrUserId: users.hr.id, comment: 'x' },
          randomUUID(),
        ),
      () =>
        rejectAfterPolygraph(
          as(users.headHr),
          app.id,
          { expectedVersion, reasonCode: 'POLYGRAPH_FAILED', comment: 'x' },
          randomUUID(),
        ),
      () => record(users.hr),
    ])
      await expect(call()).rejects.toBeInstanceOf(InvalidTransitionError);
    expect(await version()).toBe(expectedVersion);
  });
});

const ALL_ACTORS = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'lead',
  'headHr',
  'hr',
] as const;

const ALLOWED = {
  REJECT: ['admin', 'head', 'headHr', 'hr'],
  WITHDRAW: ['admin', 'head', 'owner'],
  MOVE_BACK: ['admin', 'head', 'headHr'],
} as const satisfies Record<string, readonly Actor[]>;

const RUN = { REJECT: reject, WITHDRAW: withdraw, MOVE_BACK: back };
const KINDS = ['REJECT', 'WITHDRAW', 'MOVE_BACK'] as const;

describe.each(['POLYGRAPH', 'OFFER'] as const)(
  'roles at %s: offered and accepted agree [D241, PIPE-08]',
  (stage) => {
    const seed: Seed = {
      stage,
      status: stage === 'OFFER' ? 'PASSED' : 'PENDING_REVIEW',
    };

    it.each(ALL_ACTORS)('for %s', async (actor) => {
      const allowed = (kind: (typeof KINDS)[number]) =>
        (ALLOWED[kind] as readonly Actor[]).includes(actor);
      await reset(seed);
      const card = await getCandidateCard(
        as(users[actor]),
        app.candidateId,
      ).catch((error: unknown) => error);
      if (!(card instanceof Error)) {
        const offered = (
          card as Awaited<ReturnType<typeof getCandidateCard>>
        ).applications.find((item) => item.id === app.id)!;
        expect({
          REJECT: offered.canReject,
          WITHDRAW: offered.canWithdraw,
          MOVE_BACK: offered.actions.some(
            (item) => item.action === 'MOVE_BACK',
          ),
        }).toEqual({
          REJECT: allowed('REJECT'),
          WITHDRAW: allowed('WITHDRAW'),
          MOVE_BACK: allowed('MOVE_BACK'),
        });
      }
      const board = await listApplicationBoard(as(users[actor]), {
        verticalId: app.verticalId,
        mine: false,
      });
      const boardCard = board.columns
        .flatMap((column) => column.items)
        .find((item) => item.id === app.id);
      for (const { action } of boardCard?.actions ?? [])
        if (
          action === 'REJECT' ||
          action === 'WITHDRAW' ||
          action === 'MOVE_BACK'
        )
          expect(allowed(action), action).toBe(true);
      for (const kind of KINDS) {
        await reset(seed);
        const call = RUN[kind](users[actor]);
        if (allowed(kind))
          await expect(call, kind).resolves.toMatchObject({ version: 2 });
        else {
          await expect(call, kind).rejects.toBeInstanceOf(ForbiddenError);
          expect(await row()).toMatchObject({ stage, version: 1 });
        }
      }
    });

    it.each(['finance', 'foreignHeadHr'] as const)(
      'discloses nothing to %s',
      async (actor) => {
        await reset(seed);
        for (const kind of KINDS)
          await expect(RUN[kind](users[actor]), kind).rejects.toBeInstanceOf(
            actor === 'foreignHeadHr' && kind === 'WITHDRAW'
              ? ForbiddenError
              : NotFoundError,
          );
        expect(await row()).toMatchObject({ stage, version: 1 });
      },
    );

    it('offers the HR reasons to those who may reject', async () => {
      for (const actor of ALLOWED.REJECT)
        await expect(
          listRejectionReasons(as(users[actor]), { audience: 'HR' }),
        ).resolves.toBeDefined();
    });
  },
);

describe('«Офер» [D240, D241]', () => {
  const offer: Seed = { stage: 'OFFER', status: 'PASSED' };

  it.each(['OPEN', 'ON_HOLD', 'FILLED'])(
    'moves back to a new attempt of the same HR on a %s vacancy',
    async (status) => {
      await reset(offer);
      await vacancy(status);
      const [passed] = await attempts();
      const from = await watermark();
      await expect(back(users.headHr)).resolves.toMatchObject({
        stage: 'POLYGRAPH',
        version: 2,
      });
      const after = await attempts();
      expect(after[0]).toEqual(passed);
      expect(after[1]).toMatchObject({
        attemptNo: 2,
        status: 'ASSIGNED',
        hrUserId: users.hr.id,
      });
      const events = await eventsSince(from);
      expect(events.map((event) => event.type).sort()).toEqual([
        'application.stage_changed',
        'polygraph.assigned',
      ]);
      expect(
        events.find((event) => event.type === 'polygraph.assigned')!.payload,
      ).toMatchObject({
        attemptNo: 2,
        hrUserId: users.hr.id,
        recipientUserIds: [users.hr.id],
      });
      await counters();
    },
  );

  it('refuses a move back on a cancelled vacancy and closes there', async () => {
    await reset(offer);
    await vacancy('CANCELLED');
    await expect(back(users.headHr)).rejects.toMatchObject({
      code: 'VACANCY_NOT_OPEN',
    });
    expect(await attempts()).toHaveLength(1);
    await expect(reject(users.headHr)).resolves.toMatchObject({
      stage: 'REJECTED',
    });
    await counters();
  });

  it.each(['inactive', 'without the role'])(
    'leaves the new attempt unassigned when the HR is %s',
    async (kind) => {
      const gone = await addUser(db, 'HR', app.verticalId);
      await reset({ ...offer, hrUserId: gone.id });
      if (kind === 'inactive')
        await db.admin`update app.app_user set is_active = false,
          deactivated_at = now() where id = ${gone.id}`;
      else await db.admin`delete from app.user_role where user_id = ${gone.id}`;
      await back(users.head);
      expect((await attempts())[1]).toMatchObject({
        status: 'UNASSIGNED',
        hrUserId: null,
      });
    },
  );

  it('undoes a rejection at «Офер» without a new attempt', async () => {
    await reset(offer);
    await reject(users.headHr);
    await expect(undo(users.head)).resolves.toMatchObject({ stage: 'OFFER' });
    expect(await attempts()).toMatchObject([{ status: 'PASSED' }]);
  });
});

describe('undo of a rejection [D251]', () => {
  async function rejected(seed: Seed) {
    await reset(seed);
    await reject(users.headHr);
  }

  it('keeps HR, place and a time still in the future', async () => {
    const [place] = await db.admin<{ id: string }[]>`
      insert into app.polygraph_location (name, city, address, is_active)
      values (${`Вимкнене ${randomUUID()}`}, 'Місто', 'Адреса', false)
      returning id`;
    await rejected({
      status: 'SCHEDULED',
      scheduledAt: FUTURE,
      locationId: place!.id,
    });
    const [cancelled] = await attempts();
    const from = await watermark();
    await expect(undo(users.head)).resolves.toMatchObject({
      stage: 'POLYGRAPH',
      version: 3,
    });
    const after = await attempts();
    expect(after[0]).toEqual(cancelled);
    expect(after[1]).toMatchObject({
      attemptNo: 2,
      status: 'SCHEDULED',
      hrUserId: users.hr.id,
      locationId: place!.id,
      city: 'Тестове місто',
      address: 'вул. Перевірочна, 7',
      directions: 'Другий поверх',
      scheduledAt: new Date(FUTURE),
      cancelledAt: null,
    });
    expect(
      (await eventsSince(from))
        .map((event) => event.type)
        .filter((type) => type.startsWith('polygraph.'))
        .sort(),
    ).toEqual(['polygraph.assigned', 'polygraph.scheduled']);
    await counters();
  });

  it.each(['SCHEDULED', 'PENDING_REVIEW', 'ASSIGNED'])(
    'gives a %s attempt with a passed or absent time back as assigned',
    async (status) => {
      await rejected({ status });
      await undo(users.head);
      expect((await attempts())[1]).toMatchObject({
        status: 'ASSIGNED',
        hrUserId: users.hr.id,
        city: null,
        scheduledAt: null,
      });
    },
  );

  it('leaves it unassigned for an inactive HR or an unassigned one', async () => {
    const gone = await addUser(db, 'HR', app.verticalId);
    await rejected({
      status: 'SCHEDULED',
      scheduledAt: FUTURE,
      hrUserId: gone.id,
    });
    await db.admin`update app.app_user set is_active = false,
      deactivated_at = now() where id = ${gone.id}`;
    await undo(users.head);
    expect((await attempts())[1]).toMatchObject({
      status: 'UNASSIGNED',
      hrUserId: null,
    });
    await rejected({ status: 'UNASSIGNED' });
    await undo(users.head);
    expect((await attempts())[1]).toMatchObject({ status: 'UNASSIGNED' });
  });

  it('creates an unassigned attempt when none exists', async () => {
    await rejected({});
    await db.admin`delete from app.polygraph_result where polygraph_id in
      (select id from app.polygraph where application_id = ${app.id})`;
    await db.admin`delete from app.polygraph where application_id = ${app.id}`;
    await undo(users.head);
    expect(await attempts()).toMatchObject([
      { attemptNo: 1, status: 'UNASSIGNED' },
    ]);
  });

  it('keeps a decided attempt final', async () => {
    await rejected({ status: 'FAILED' });
    const before = await attempts();
    await undo(users.head);
    expect(await attempts()).toEqual(before);
  });
});

describe('one outcome under races [ADR-028 §5]', () => {
  it.each(['confirm first', 'move back first'])(
    'confirm against move back by Head HR, %s',
    async (order) => {
      await reset();
      const confirm = () => review(users.headHr, 1);
      const move = () => back(users.headHr2, 1);
      const results = await queued(
        ...(order === 'confirm first' ? [confirm, move] : [move, confirm]),
      );
      expect(results.map(codeOf)).toEqual(['OK', 'STALE_STATE']);
      expect(await attempts()).toMatchObject([
        { status: order === 'confirm first' ? 'PASSED' : 'CANCELLED' },
      ]);
      await counters();
    },
  );

  it.each([
    ['a result', 'SCHEDULED', (file?: string) => record(users.hr, file, 1)],
    ['a corrected result', 'RESULT_RETURNED', () => record(users.hr, '', 1)],
    ['a return', 'PENDING_REVIEW', () => sendBack(users.headHr, 1)],
  ] as const)('a withdrawal against %s', async (_, status, write) => {
    for (const first of [true, false]) {
      await reset({ status });
      const file = status === 'SCHEDULED' ? await readyFile() : undefined;
      const close = () => withdraw(users.owner, 1);
      const send = () => write(file);
      const results = await queued(...(first ? [close, send] : [send, close]));
      expect(results.map(codeOf)).toEqual(['OK', 'STALE_STATE']);
    }
  });

  it('keeps one of an undo and a new application of the group', async () => {
    for (const first of [true, false]) {
      await reset({ status: 'SCHEDULED', scheduledAt: FUTURE });
      await reject(users.headHr);
      const [other] = await db.admin<{ id: string }[]>`
        insert into app.vacancy (title, vertical_id, position_id, created_by,
          team_lead_id, status, opened_at)
        select title, vertical_id, position_id, created_by, team_lead_id,
          'OPEN', opened_at from app.vacancy where id = ${app.vacancyId}
        returning id`;
      const restore = () => undo(users.head, 2);
      const add = () =>
        createApplication(
          as(users.head),
          {
            candidateId: app.candidateId,
            vacancyId: other!.id,
            ownerId: users.owner.id,
            acknowledged: [],
          },
          randomUUID(),
        );
      const results = await queued(
        ...(first ? [restore, add] : [add, restore]),
      );
      expect(codeOf(results[0]!)).toBe('OK');
      expect(codeOf(results[1]!)).toBe('ACTIVE_APPLICATION_IN_GROUP');
      expect(await attempts()).toHaveLength(first ? 2 : 1);
      await db.admin`update app.application set deleted_at = now(),
        deleted_by = ${users.admin.id}, delete_reason = 'тест'
        where vacancy_id = ${other!.id}`;
    }
  });

  const upload = async (label: string) => {
    const bytes = new TextEncoder().encode(`%PDF-1.7 ${label}`);
    const { fileId } = await createUploadIntent(
      as(users.hr),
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
    const [file] = await db.admin<{ key: string; createdAt: Date }[]>`
      select storage_key as key, created_at as "createdAt"
      from app.file_object where id = ${fileId}`;
    storage.put('polygraph', file!.key, bytes);
    return { fileId, createdAt: file!.createdAt };
  };

  const readyFile = async () => {
    const { fileId } = await upload('result');
    await completeUpload(as(users.hr), fileId, storage);
    return fileId;
  };

  const cleanAfter = async (from: Date) => {
    await db.admin`delete from app.job_run`;
    await runFilesCleanup(
      drizzle(db.runtime, { schema }),
      fixedClock(new Date(from.getTime() + 25 * HOUR + ++tick * 1000)),
      storage,
    );
  };

  const statusOf = async (fileId: string) =>
    (
      await db.admin<{ status: string }[]>`
        select status from app.file_object where id = ${fileId}`
    )[0]!.status;

  it('keeps an upload that lost to a close out of the history and cleans it', async () => {
    await reset({ status: 'SCHEDULED' });
    const { fileId, createdAt } = await upload('late');
    await reject(users.head);
    await completeUpload(as(users.hr), fileId, storage);
    await expect(record(users.hr, fileId)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
    await cleanAfter(createdAt);
    expect(await statusOf(fileId)).toBe('PURGED');
  });

  it('keeps the file of a cancelled attempt readable after cleanup', async () => {
    await reset({ status: 'SCHEDULED' });
    const { fileId, createdAt } = await upload('kept');
    await completeUpload(as(users.hr), fileId, storage);
    await record(users.hr, fileId);
    await reject(users.headHr);
    await cleanAfter(createdAt);
    expect(await statusOf(fileId)).toBe('READY');
    const [result] = await db.admin<{ id: string }[]>`
      select id from app.polygraph_result where file_id = ${fileId}`;
    const open = (user: User) =>
      issuePolygraphFileUrl(
        as(user),
        { applicationId: app.id, resultId: result!.id },
        { disposition: 'attachment' },
        storage,
      );
    for (const actor of ['admin', 'headHr', 'hr'] as const)
      await expect(open(users[actor])).resolves.toBeDefined();
    for (const actor of ['head', 'owner', 'lead', 'finance'] as const)
      await expect(open(users[actor])).rejects.toBeInstanceOf(NotFoundError);
  });
});

type Grant = readonly [BuiltinRole, 'own' | 'other'];
type Command = 'REJECT' | 'WITHDRAW' | 'MOVE_BACK' | 'UNDO';

const MIXED: readonly {
  readonly name: string;
  readonly grants: readonly [Grant, Grant];
  readonly allowed: readonly Command[];
  readonly refusal: typeof ForbiddenError | typeof NotFoundError;
}[] = [
  {
    name: 'head of HR here and head of recruiting elsewhere',
    grants: [
      ['HEAD_HR', 'own'],
      ['HEAD_RECRUITER', 'other'],
    ],
    allowed: ['REJECT', 'MOVE_BACK'],
    refusal: ForbiddenError,
  },
  {
    name: 'head of recruiting here and HR elsewhere',
    grants: [
      ['HEAD_RECRUITER', 'own'],
      ['HR', 'other'],
    ],
    allowed: ['REJECT', 'WITHDRAW', 'MOVE_BACK', 'UNDO'],
    refusal: ForbiddenError,
  },
  {
    name: 'recruiter here and head of HR elsewhere',
    grants: [
      ['RECRUITER', 'own'],
      ['HEAD_HR', 'other'],
    ],
    allowed: [],
    refusal: NotFoundError,
  },
  {
    name: 'HR and head of recruiting here',
    grants: [
      ['HR', 'own'],
      ['HEAD_RECRUITER', 'own'],
    ],
    allowed: ['REJECT', 'WITHDRAW', 'MOVE_BACK', 'UNDO'],
    refusal: ForbiddenError,
  },
  {
    name: 'head of HR in both verticals',
    grants: [
      ['HEAD_HR', 'own'],
      ['HEAD_HR', 'other'],
    ],
    allowed: ['REJECT', 'MOVE_BACK'],
    refusal: ForbiddenError,
  },
  {
    name: 'HR and head of recruiting elsewhere only',
    grants: [
      ['HR', 'other'],
      ['HEAD_RECRUITER', 'other'],
    ],
    allowed: [],
    refusal: NotFoundError,
  },
];

describe.each(['POLYGRAPH', 'OFFER'] as const)(
  'users with two roles at %s [PIPE-08, D241]',
  (stage) => {
    const seed = {
      stage,
      status: stage === 'OFFER' ? 'PASSED' : 'PENDING_REVIEW',
    } as const;

    it.each(MIXED)('$name', async ({ grants, allowed, refusal }) => {
      const verticals = { own: app.verticalId, other: otherVerticalId };
      const [[first, firstAt], [second, secondAt]] = grants;
      const user = await addUser(db, first, verticals[firstAt]);
      await db.admin`insert into app.user_role (user_id, role, vertical_id)
        values (${user.id}, ${second}, ${verticals[secondAt]})`;
      const mixed: User = {
        ...user,
        roles: [
          ...user.roles,
          { role: second, verticalId: verticals[secondAt] },
        ],
      };
      const commands: Record<Command, () => Promise<unknown>> = {
        REJECT: () => reject(mixed),
        WITHDRAW: () => withdraw(mixed),
        MOVE_BACK: () => back(mixed),
        UNDO: () => undo(mixed),
      };
      for (const command of Object.keys(commands) as Command[]) {
        await reset(seed);
        if (command === 'UNDO') await reject(users.admin);
        const before = await row();
        const call = commands[command]();
        if (allowed.includes(command)) {
          await expect(call, command).resolves.toMatchObject({
            version: before.version + 1,
          });
        } else {
          await expect(call, command).rejects.toBeInstanceOf(refusal);
          expect(await row(), command).toEqual(before);
        }
      }
    });
  },
);

describe('an undo that waited for a lock [ADR-028 §5, D251]', () => {
  const DAY = 24 * HOUR;

  const waited = async (by: number) => {
    const requested = nextTime();
    let current = requested;
    const ctx = { ...as(users.head), clock: { now: () => current } };
    const [result] = await whileLocked(
      [
        () =>
          undoApplicationClose(
            ctx,
            app.id,
            { expectedVersion: 2, comment: COMMENT },
            randomUUID(),
          ),
      ],
      () => {
        current = new Date(by);
      },
    );
    return codeOf(result!);
  };

  it('keeps no time that passed meanwhile and judges the 7 days at arrival', async () => {
    await reset({ status: 'SCHEDULED', scheduledAt: FUTURE });
    await reject(users.headHr);
    expect(await waited(Date.parse(FUTURE) + 8 * DAY)).toBe('OK');
    expect((await attempts()).at(-1)).toMatchObject({
      attemptNo: 2,
      status: 'ASSIGNED',
      scheduledAt: null,
    });
  });

  it('judges the 5 seconds of the Team Lead at arrival', async () => {
    await reset({ status: 'UNASSIGNED' });
    await clear();
    await db.admin`update app.application set stage = 'SUBMITTED_TO_TL',
      max_stage_reached = 3, tl_decision = 'PENDING' where id = ${app.id}`;
    await recountStageCounts(drizzle(db.runtime, { schema }));
    const declinedAt = nextTime();
    await declineByTeamLead(
      as(users.lead, declinedAt),
      app.id,
      declineByTeamLeadSchema.parse({
        expectedVersion: 1,
        reasonCode: 'TL_DECLINED_PROFILE',
      }),
      randomUUID(),
    );
    let current = new Date(declinedAt.getTime() + 3000);
    const ctx = { ...as(users.lead), clock: { now: () => current } };
    const [result] = await whileLocked(
      [
        () =>
          undoApplicationClose(
            ctx,
            app.id,
            { expectedVersion: 2 },
            randomUUID(),
          ),
      ],
      () => {
        current = new Date(declinedAt.getTime() + 60_000);
      },
    );
    expect(codeOf(result!)).toBe('OK');
  });
});

describe('no comment or outcome leaves a close [D242]', () => {
  const readers = [
    'admin',
    'head',
    'owner',
    'sourcer',
    'bystander',
    'lead',
    'headHr',
    'hr',
  ] as const;

  async function surfaces(
    actor: Actor,
    revision: { id: string; fileId: string },
    allowRestrictedDetail: boolean,
  ) {
    const ctx = () => as(users[actor]);
    const reads = [
      async () => {
        const detail = await getApplication(ctx(), app.id);
        if (!allowRestrictedDetail) return detail;
        const polygraph = detail.polygraphDetails;
        expect(polygraph?.latest).toMatchObject({
          status: 'CANCELLED',
          state: 'CANCELLED',
          attemptNo: 1,
        });
        expect(polygraph?.attempts).toHaveLength(1);
        expect(polygraph?.latest).toEqual(polygraph?.attempts?.[0]);
        const withoutRevision = (
          attempt: NonNullable<NonNullable<typeof polygraph>['latest']>,
        ) => {
          const { revisions, ...neutral } = attempt;
          expect(revisions).toEqual([
            {
              ...revision,
              revisionNo: 1,
              outcome: 'PASS',
              comment: RESULT_NOTE,
              recordedBy: users.hr.id,
              recordedByName: expect.any(String),
              recordedByActive: true,
              recordedAt: expect.any(String),
              returnedBy: null,
              returnedAt: null,
              returnComment: null,
            },
          ]);
          return neutral;
        };
        return {
          ...detail,
          polygraphDetails: {
            ...polygraph,
            latest: withoutRevision(polygraph!.latest!),
            attempts: polygraph!.attempts!.map(withoutRevision),
          },
        };
      },
      () => getCandidateCard(ctx(), app.candidateId),
      ...HISTORY_FILTERS.map((filter) => async () => {
        const history = await getCandidateHistory(ctx(), app.candidateId, {
          filter,
        });
        for (const event of history.items)
          if (event.type === 'polygraph.cancelled')
            expect(event.data).toEqual({ attemptNo: expect.any(Number) });
        return history;
      }),
      () =>
        listApplicationBoard(ctx(), {
          verticalId: app.verticalId,
          mine: false,
        }),
      () =>
        listCalendar(ctx(), {
          from: '2026-01-01T00:00:00Z',
          to: '2026-02-01T00:00:00Z',
        }),
      () => listMyTasks(ctx()),
      () => listVacancyHistoryPage(ctx(), app.vacancyId, {}),
    ];
    const out: unknown[] = [];
    for (const [index, read] of reads.entries())
      out.push(
        await read().catch((error: Error) => {
          if (index === 0 && allowRestrictedDetail) throw error;
          if (
            !(error instanceof ForbiddenError) &&
            !(error instanceof NotFoundError)
          )
            throw error;
          return { refused: error.name };
        }),
      );
    return JSON.stringify(out);
  }

  it('keeps preserved revisions restricted after each close', async () => {
    for (const run of [reject, withdraw, back]) {
      await reset();
      const [revision] = await db.admin<{ id: string; fileId: string }[]>`
        select r.id, r.file_id as "fileId" from app.polygraph_result r
        join app.polygraph p on p.id = r.polygraph_id
        where p.application_id = ${app.id} and p.attempt_no = 1`;
      await run(users.admin);
      for (const actor of readers) {
        const allowRestrictedDetail =
          actor === 'admin' ||
          (run !== back && ['headHr', 'hr'].includes(actor));
        const text = await surfaces(actor, revision!, allowRestrictedDetail);
        expect(text, actor).not.toContain(RESULT_NOTE);
        expect(text, actor).not.toContain(COMMENT);
        expect(text, actor).not.toContain(revision!.fileId);
        expect(text, actor).not.toContain(revision!.id);
        expect(text, actor).not.toMatch(/"outcome"/);
      }
    }
    const stored = await db.admin`select
      (select json_agg(e.payload) from app.entity_event e)::text as events,
      (select json_agg(a) from app.audit_log a)::text as audit,
      (select json_agg(k) from app.idempotency_key k)::text as keys,
      (select json_agg(c) from app.change_feed c)::text as feed`;
    const text = JSON.stringify(stored);
    for (const note of [RESULT_NOTE, COMMENT]) expect(text).not.toContain(note);
  });
});
