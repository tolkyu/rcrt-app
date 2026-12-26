import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HISTORY_FILTERS } from '../../lib/candidate-history';
import { fileStorageKey } from '../../lib/file-content';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { auditQuerySchema } from '../../lib/schemas/audit';
import {
  candidateListQuerySchema,
  candidateSearchBodySchema,
} from '../../lib/schemas/candidate';
import { globalSearchBodySchema } from '../../lib/schemas/global-search';
import { reviewPolygraphSchema } from '../../lib/schemas/polygraph';
import type { BuiltinRole } from '../../server/authz/types';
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
  ValidationError,
} from '../../server/http/errors';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listApplicationBoard } from '../../server/services/application-board';
import { rejectApplication } from '../../server/services/application-close';
import { getApplication } from '../../server/services/application-read';
import { undoApplicationClose } from '../../server/services/application-undo';
import { listAudit } from '../../server/services/audit';
import { listCalendar } from '../../server/services/calendar';
import {
  listCandidatePage,
  searchCandidatePage,
} from '../../server/services/candidate';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { getDashboardKpi } from '../../server/services/dashboard';
import { searchEverywhere } from '../../server/services/global-search';
import { assignPolygraph } from '../../server/services/polygraph-assign';
import { rejectAfterPolygraph } from '../../server/services/polygraph-reject';
import { retakePolygraph } from '../../server/services/polygraph-retake';
import { reviewPolygraph } from '../../server/services/polygraph-review';
import { listRejectionReasons } from '../../server/services/rejection-reasons';
import { listMyTasks } from '../../server/services/tasks';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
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
  bystander: 'RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  hr: 'HR',
  hr2: 'HR',
  finance: 'FINANCE',
  foreignHeadHr: 'HEAD_HR',
  foreignHr: 'HR',
};

const reviewers: readonly Actor[] = ['admin', 'headHr'];
const forbidden: readonly Actor[] = [
  'head',
  'owner',
  'sourcer',
  'bystander',
  'lead',
  'hr',
  'foreignHr',
];
const hidden: readonly Actor[] = ['finance', 'foreignHeadHr'];

const START = Date.parse(FIXED_CLOCK_ISO);
const RESULT_NOTE = 'СЕКРЕТ-ВИСНОВОК-7781';
const REVIEW_NOTE = 'СЕКРЕТ-ПЕРЕВІРКА-7782';
const RETAKE_NOTE = 'СЕКРЕТ-ПОВТОР-7783';
const REJECT_NOTE = 'СЕКРЕТ-ВІДМОВА-7784';
const NOTES = [RESULT_NOTE, REVIEW_NOTE, RETAKE_NOTE, REJECT_NOTE];
const FAILED_REASON = 'POLYGRAPH_FAILED';

let tick = 0;
const nextTime = () => new Date(START + ++tick * 120_000);
const as = (user: User, at: Date = nextTime()) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(at),
});

interface Seed {
  readonly status?: 'PENDING_REVIEW' | 'FAILED' | 'NOT_CONFIRMED' | 'SCHEDULED';
  readonly outcome?: 'PASS' | 'FAIL';
}

async function vacancy(status: string) {
  await db.admin`alter table app.vacancy disable trigger user`;
  await db.admin`update app.vacancy set status = ${status},
    closed_at = case when ${status} in ('FILLED','CANCELLED') then ${FIXED_CLOCK_ISO}::timestamptz end,
    cancelled_at = case when ${status} = 'CANCELLED' then ${FIXED_CLOCK_ISO}::timestamptz end
    where id = ${app.vacancyId}`;
  await db.admin`alter table app.vacancy enable trigger user`;
}

async function reset({
  status = 'PENDING_REVIEW',
  outcome = 'PASS',
}: Seed = {}) {
  await db.admin`delete from app.polygraph_result where polygraph_id in
    (select id from app.polygraph where application_id = ${app.id})`;
  await db.admin`delete from app.polygraph where application_id = ${app.id}`;
  const [attempt] = await db.admin<{ id: string }[]>`insert into app.polygraph
    (application_id, attempt_no, status, hr_user_id, city, address, scheduled_at)
    values (${app.id}, 1, ${status}, ${users.hr.id}, 'Тестове місто',
      'вул. Перевірочна, 7', '2026-01-14T09:00:00Z') returning id`;
  if (status !== 'SCHEDULED') {
    const fileId = randomUUID();
    await db.admin`insert into app.file_object
      (id, bucket, storage_key, vertical_id, owner_type, owner_id,
        original_filename, mime_type, size_bytes, uploaded_by)
      values (${fileId}, 'polygraph', ${fileStorageKey(app.verticalId, fileId)},
        ${app.verticalId}, 'polygraph',
        ${attempt!.id}, 'result.pdf', 'application/pdf', 10, ${users.hr.id})`;
    await db.admin`insert into app.polygraph_result
      (polygraph_id, revision_no, outcome, comment, file_id, recorded_by, recorded_at)
      values (${attempt!.id}, 1, ${outcome}, ${RESULT_NOTE}, ${fileId},
        ${users.hr.id}, now())`;
  }
  await vacancy('OPEN');
  await db.admin`update app.application set stage = 'POLYGRAPH', max_stage_reached = 5,
    version = 1, closed_at = null, closed_by = null, closed_from_stage = null,
    closed_reason_code = null, handover_due_at = null where id = ${app.id}`;
  await recountStageCounts(drizzle(db.runtime, { schema }));
}

const attempts = () =>
  db.admin<
    {
      id: string;
      attemptNo: number;
      status: string;
      hrUserId: string;
      reviewedBy: string | null;
      reviewComment: string | null;
    }[]
  >`select id, attempt_no as "attemptNo", status, hr_user_id as "hrUserId",
    reviewed_by as "reviewedBy", review_comment as "reviewComment"
    from app.polygraph where application_id = ${app.id} order by attempt_no`;

const applicationRow = async () =>
  (
    await db.admin<
      {
        stage: string;
        version: number;
        reason: string | null;
        closedFrom: string | null;
        closedBy: string | null;
        handoverDueAt: Date | null;
      }[]
    >`select stage, version, closed_reason_code as reason,
      closed_from_stage as "closedFrom", closed_by as "closedBy",
      handover_due_at as "handoverDueAt"
      from app.application where id = ${app.id}`
  )[0]!;

const stageCounts = () =>
  db.admin<{ stage: string; count: number }[]>`
    select stage, count from app.vacancy_stage_count
    where vacancy_id = ${app.vacancyId} and count > 0 order by stage`;

const countOf = async (stage: string) =>
  (await stageCounts()).find((row) => row.stage === stage)?.count ?? 0;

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
      pii: unknown;
      sensitivity: string;
    }[]
  >`select e.type, e.payload, p.data as pii, e.sensitivity
    from app.entity_event e left join app.entity_event_pii p on p.event_id = e.id
    where e.application_id = ${app.id} and e.id > ${id}::bigint order by e.id`;

const review = (
  user: User,
  body: Partial<{
    decision: 'CONFIRM' | 'NOT_CONFIRM';
    comment: string;
    expectedVersion: number;
  }> = {},
  key: string = randomUUID(),
) =>
  reviewPolygraph(
    as(user),
    app.id,
    reviewPolygraphSchema.parse({
      expectedVersion: 1,
      decision: 'CONFIRM',
      ...body,
    }),
    key,
  );

const retake = (
  user: User,
  body: Partial<{ hrUserId: string; expectedVersion: number }> = {},
  key: string = randomUUID(),
) =>
  retakePolygraph(
    as(user),
    app.id,
    {
      expectedVersion: 1,
      hrUserId: users.hr.id,
      comment: RETAKE_NOTE,
      ...body,
    },
    key,
  );

const reject = (
  user: User,
  body: Partial<{ reasonCode: string; expectedVersion: number }> = {},
  key: string = randomUUID(),
) =>
  rejectAfterPolygraph(
    as(user),
    app.id,
    {
      expectedVersion: 1,
      reasonCode: FAILED_REASON,
      comment: REJECT_NOTE,
      ...body,
    },
    key,
  );

const plainReject = (user: User, reasonCode = FAILED_REASON) =>
  rejectApplication(
    as(user),
    app.id,
    { expectedVersion: 1, reasonCode, comment: 'звичайна відмова' },
    randomUUID(),
  );

const commands = [
  { name: 'review', seed: {} as Seed, run: (user: User) => review(user) },
  {
    name: 'retake',
    seed: { status: 'FAILED' } as Seed,
    run: (user: User) => retake(user),
  },
  {
    name: 'reject',
    seed: { status: 'NOT_CONFIRMED' } as Seed,
    run: (user: User) => reject(user),
  },
];

const multi = async (
  ...roles: readonly (readonly [BuiltinRole, string])[]
): Promise<User> => {
  const [first, ...rest] = roles;
  const user = await addUser(db, first![0], first![1]);
  for (const [role, verticalId] of rest) {
    await db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${user.id}, ${role}, ${verticalId})`;
    user.roles.push({ role, verticalId });
  }
  return user;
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
}, 300_000);
afterAll(() => db.drop());

describe.each(commands)('$name by role [POLY-05]', ({ seed, run }) => {
  beforeEach(() => reset(seed));

  it.each(reviewers)('is allowed for %s', async (actor) => {
    await expect(run(users[actor])).resolves.toMatchObject({ version: 2 });
  });

  it.each(forbidden)('is forbidden for %s', async (actor) => {
    const before = await attempts();
    await expect(run(users[actor])).rejects.toBeInstanceOf(ForbiddenError);
    expect(await attempts()).toEqual(before);
    expect(await applicationRow()).toMatchObject({
      stage: 'POLYGRAPH',
      version: 1,
    });
  });

  it.each(hidden)('is not found for %s', async (actor) => {
    await expect(run(users[actor])).rejects.toBeInstanceOf(NotFoundError);
    expect(await applicationRow()).toMatchObject({ version: 1 });
  });

  it('counts the right held in this vertical only', async () => {
    const elsewhere = await multi(
      ['HR', app.verticalId],
      ['HEAD_HR', otherVerticalId],
    );
    await expect(run(elsewhere)).rejects.toBeInstanceOf(ForbiddenError);
    const here = await multi(
      ['RECRUITER', app.verticalId],
      ['HEAD_HR', app.verticalId],
      ['HEAD_HR', otherVerticalId],
    );
    await expect(run(here)).resolves.toMatchObject({ version: 2 });
  });
});

describe('review [POLY-05, T14, D183, D247]', () => {
  it('moves a confirmed pass to «Офер» with counters and a trail without the outcome', async () => {
    await reset();
    const counts = {
      polygraph: await countOf('POLYGRAPH'),
      offer: await countOf('OFFER'),
    };
    const from = await watermark();
    await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
    const dto = await review(users.headHr, { comment: REVIEW_NOTE });
    expect(dto).toMatchObject({ stage: 'OFFER', version: 2 });
    expect(await attempts()).toMatchObject([
      {
        status: 'PASSED',
        reviewedBy: users.headHr.id,
        reviewComment: REVIEW_NOTE,
      },
    ]);
    expect(await countOf('POLYGRAPH')).toBe(counts.polygraph - 1);
    expect(await countOf('OFFER')).toBe(counts.offer + 1);
    const events = await eventsSince(from);
    expect(events.map((event) => event.type)).toEqual([
      'polygraph.reviewed',
      'application.stage_changed',
    ]);
    expect(events[0]).toMatchObject({ pii: null, sensitivity: 'GENERAL' });
    expect(events[0]!.payload.recipientUserIds).toEqual(
      expect.arrayContaining([users.owner.id, users.lead.id, users.hr.id]),
    );
    expect(events[0]!.payload.recipientUserIds).not.toContain(users.headHr.id);
    expect(events[1]).toMatchObject({
      pii: null,
      payload: {
        v: 1,
        from: 'POLYGRAPH',
        to: 'OFFER',
        via: 'POLYGRAPH_REVIEW',
      },
    });
    expect(events[1]!.payload).not.toHaveProperty('recipientUserIds');
    const [audit] = await db.admin`select before, after, details
      from app.audit_log where action = 'polygraph.reviewed'
      order by id desc limit 1`;
    expect(audit).toEqual({
      before: null,
      after: null,
      details: {
        attemptNo: 1,
        fields: ['reviewed_by', 'reviewed_at', 'review_comment'],
      },
    });
    expect(
      await db.admin`select kind from app.change_feed where entity_id = ${app.id}`,
    ).toEqual([{ kind: 'stage_changed' }]);
  });

  it('audits the comment field only when a comment is set', async () => {
    await reset();
    await review(users.headHr);
    const [audit] = await db.admin`select details from app.audit_log
      where action = 'polygraph.reviewed' order by id desc limit 1`;
    expect(audit).toEqual({
      details: { attemptNo: 1, fields: ['reviewed_by', 'reviewed_at'] },
    });
  });

  it('keeps a confirmed fail and a refusal at «Поліграф» under one operation', async () => {
    await db.admin`delete from app.idempotency_key where operation like 'polygraph.%'`;
    for (const [seed, decision, status] of [
      [{ outcome: 'FAIL' }, 'CONFIRM', 'FAILED'],
      [{ outcome: 'PASS' }, 'NOT_CONFIRM', 'NOT_CONFIRMED'],
    ] as const) {
      await reset(seed);
      const before = await stageCounts();
      const from = await watermark();
      const dto = await review(users.headHr, {
        decision,
        ...(decision === 'NOT_CONFIRM' ? { comment: REVIEW_NOTE } : {}),
      });
      expect(dto).toMatchObject({ stage: 'POLYGRAPH', version: 2 });
      expect(await attempts()).toMatchObject([{ status }]);
      expect(await stageCounts()).toEqual(before);
      expect((await eventsSince(from)).map((event) => event.type)).toEqual([
        'polygraph.reviewed',
      ]);
    }
    expect(
      await db.admin`select distinct operation from app.idempotency_key
        where operation like 'polygraph.%'`,
    ).toEqual([{ operation: 'polygraph.review' }]);
  });

  it('lets the Head HR review a result recorded by the same person', async () => {
    await reset();
    await db.admin`update app.polygraph_result set recorded_by = ${users.headHr.id}
      where polygraph_id in (select id from app.polygraph where application_id = ${app.id})`;
    await expect(review(users.headHr)).resolves.toMatchObject({
      stage: 'OFFER',
    });
  });

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
  ])('refuses a pass on a %s vacancy only', async (status, code) => {
    await reset();
    await vacancy(status);
    await expect(review(users.headHr)).rejects.toMatchObject({ code });
    expect(await attempts()).toMatchObject([{ status: 'PENDING_REVIEW' }]);
    await expect(
      review(users.headHr, { decision: 'NOT_CONFIRM', comment: REVIEW_NOTE }),
    ).resolves.toMatchObject({ stage: 'POLYGRAPH' });
  });

  it.each(['SCHEDULED', 'FAILED', 'NOT_CONFIRMED'] as const)(
    'refuses a review of a %s attempt',
    async (status) => {
      await reset({ status });
      await expect(review(users.headHr)).rejects.toBeInstanceOf(
        InvalidTransitionError,
      );
    },
  );

  it('replays by key, refuses a reused key, a stale version and a lost role', async () => {
    await reset();
    const gone = await addUser(db, 'HEAD_HR', app.verticalId);
    const key = randomUUID();
    const first = await review(gone, {}, key);
    expect(await review(gone, {}, key)).toEqual(first);
    await expect(
      review(gone, { decision: 'NOT_CONFIRM', comment: 'x' }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await expect(review(gone)).rejects.toMatchObject({ code: 'STALE_STATE' });
    await db.admin`delete from app.user_role where user_id = ${gone.id}`;
    await expect(review(gone, {}, key)).rejects.toBeInstanceOf(NotFoundError);
    await expect(review({ id: gone.id, roles: [] }, {}, key)).rejects.toThrow();
    const [stored] = await db.admin<{ hash: string }[]>`
      select request_hash as hash from app.idempotency_key
      where key = ${key}`;
    expect(stored!.hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('retake [POLY-05, T14c]', () => {
  it('adds the next attempt, keeps the old one and stores the comment aside', async () => {
    await reset({ status: 'FAILED', outcome: 'FAIL' });
    const before = await attempts();
    const counts = await stageCounts();
    const from = await watermark();
    const dto = await retake(users.headHr, { hrUserId: users.hr2.id });
    expect(dto).toMatchObject({ stage: 'POLYGRAPH', version: 2 });
    const after = await attempts();
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toMatchObject({
      attemptNo: 2,
      status: 'ASSIGNED',
      hrUserId: users.hr2.id,
      reviewedBy: null,
      reviewComment: null,
    });
    expect(await stageCounts()).toEqual(counts);
    expect(await eventsSince(from)).toEqual([
      {
        type: 'polygraph.retake_requested',
        sensitivity: 'GENERAL',
        pii: { comment: RETAKE_NOTE },
        payload: {
          v: 1,
          polygraphId: after[1]!.id,
          attemptNo: 2,
          recipientUserIds: [users.hr2.id, users.owner.id].sort(),
        },
      },
    ]);
    await expect(
      retake(users.headHr, { expectedVersion: 2 }),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it('replays by key without a second attempt and refuses a reused key', async () => {
    await reset({ status: 'FAILED' });
    const key = randomUUID();
    const first = await retake(users.headHr, {}, key);
    const from = await watermark();
    expect(await retake(users.headHr, {}, key)).toEqual(first);
    await expect(
      retake(users.headHr, { hrUserId: users.hr2.id }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(await eventsSince(from)).toEqual([]);
    expect(await attempts()).toHaveLength(2);
  });

  it('gives one answer for every person who cannot be chosen', async () => {
    await reset({ status: 'NOT_CONFIRMED' });
    for (const hrUserId of [
      users.owner.id,
      users.foreignHr.id,
      users.admin.id,
      randomUUID(),
    ]) {
      const error = await retake(users.headHr, { hrUserId }).catch(
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).errors).toEqual([
        { path: 'body.hrUserId', code: 'not_eligible' },
      ]);
    }
    expect(await attempts()).toHaveLength(1);
  });

  it('follows the vacancy status of an assignment', async () => {
    for (const [status, code] of [
      ['ON_HOLD', 'VACANCY_ON_HOLD'],
      ['CANCELLED', 'VACANCY_NOT_OPEN'],
    ] as const) {
      await reset({ status: 'FAILED' });
      await vacancy(status);
      await expect(retake(users.headHr)).rejects.toMatchObject({ code });
    }
    await reset({ status: 'FAILED' });
    await vacancy('FILLED');
    await expect(retake(users.headHr)).resolves.toMatchObject({ version: 2 });
  });

  it('refuses a retake while the result waits for review', async () => {
    await reset();
    await expect(retake(users.headHr)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });
});

describe('reject after review [POLY-05, T14d, D243, D245, ROUTE-05]', () => {
  it('closes with the reserved reason, moves the counters and starts no routing', async () => {
    await reset({ status: 'FAILED', outcome: 'FAIL' });
    const before = await attempts();
    const counts = {
      polygraph: await countOf('POLYGRAPH'),
      rejected: await countOf('REJECTED'),
    };
    const from = await watermark();
    const dto = await reject(users.headHr);
    expect(dto).toMatchObject({ stage: 'REJECTED', version: 2 });
    expect(await applicationRow()).toEqual({
      stage: 'REJECTED',
      version: 2,
      reason: FAILED_REASON,
      closedFrom: 'POLYGRAPH',
      closedBy: users.headHr.id,
      handoverDueAt: null,
    });
    expect(await attempts()).toEqual(before);
    expect(await countOf('POLYGRAPH')).toBe(counts.polygraph - 1);
    expect(await countOf('REJECTED')).toBe(counts.rejected + 1);
    expect(await eventsSince(from)).toEqual([
      {
        type: 'application.stage_changed',
        sensitivity: 'GENERAL',
        pii: { comment: REJECT_NOTE },
        payload: {
          v: 1,
          from: 'POLYGRAPH',
          to: 'REJECTED',
          via: 'POLYGRAPH_REVIEW',
          reasonCode: FAILED_REASON,
          recipientUserIds: [users.owner.id, users.lead.id, users.hr.id].sort(),
        },
      },
    ]);
  });

  it.each(['ON_HOLD', 'CANCELLED'])('works on a %s vacancy', async (status) => {
    await reset({ status: 'FAILED' });
    await vacancy(status);
    await expect(reject(users.headHr)).resolves.toMatchObject({
      stage: 'REJECTED',
      version: 2,
    });
  });

  it('replays by key and refuses a reused key', async () => {
    await reset({ status: 'FAILED' });
    const key = randomUUID();
    const first = await reject(users.headHr, {}, key);
    const from = await watermark();
    expect(await reject(users.headHr, {}, key)).toEqual(first);
    await expect(
      reject(users.headHr, { reasonCode: 'OTHER' }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(await eventsSince(from)).toEqual([]);
    expect(await applicationRow()).toMatchObject({ version: 2 });
  });

  it('accepts another reason and refuses an unknown one', async () => {
    await reset({ status: 'NOT_CONFIRMED' });
    await expect(
      reject(users.headHr, { reasonCode: 'NO_SUCH_REASON' }),
    ).rejects.toMatchObject({
      errors: [{ path: 'body.reasonCode', code: 'unknown_reason' }],
    });
    await expect(
      reject(users.headHr, { reasonCode: 'OTHER' }),
    ).resolves.toMatchObject({ stage: 'REJECTED' });
  });

  it.each(['PENDING_REVIEW', 'SCHEDULED'] as const)(
    'is refused while the attempt is %s',
    async (status) => {
      await reset({ status });
      await expect(reject(users.headHr)).rejects.toBeInstanceOf(
        InvalidTransitionError,
      );
    },
  );

  it('stays open to the ordinary undo and keeps the attempt', async () => {
    await reset({ status: 'FAILED' });
    await reject(users.headHr);
    await expect(
      undoApplicationClose(
        as(users.admin),
        app.id,
        { expectedVersion: 2, comment: 'помилка' },
        randomUUID(),
      ),
    ).resolves.toMatchObject({ stage: 'POLYGRAPH' });
    await expect(
      retake(users.headHr, { expectedVersion: 3 }),
    ).resolves.toMatchObject({ version: 4 });
  });

  it('keeps the reserved reason out of the ordinary reject and its list', async () => {
    for (const status of ['PENDING_REVIEW', 'FAILED'] as const)
      for (const actor of ['head', 'headHr', 'admin'] as const) {
        await reset({ status });
        await expect(plainReject(users[actor])).rejects.toMatchObject({
          errors: [{ path: 'body.reasonCode', code: 'unknown_reason' }],
        });
        expect(await applicationRow()).toMatchObject({ stage: 'POLYGRAPH' });
      }
    for (const [actor, audience] of [
      ['head', 'RECRUITER'],
      ['headHr', 'HR'],
      ['admin', 'RECRUITER'],
    ] as const) {
      const { items } = await listRejectionReasons(as(users[actor]), {
        audience,
      });
      expect(items.length).toBeGreaterThan(0);
      expect(items.map((item) => item.code)).not.toContain(FAILED_REASON);
    }
  });
});

describe('one outcome under races [POLY-05]', () => {
  const settle = async (...calls: (() => Promise<unknown>)[]) => {
    const settled = await Promise.allSettled(calls.map((call) => call()));
    expect(settled.map((item) => item.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const failed = settled.find((item) => item.status === 'rejected')!;
    expect((failed as PromiseRejectedResult).reason).toBeInstanceOf(
      ConflictError,
    );
    expect((await applicationRow()).version).toBe(2);
    return settled;
  };

  it('keeps one of two reviews', async () => {
    await reset();
    await settle(
      () => review(users.headHr),
      () => review(users.admin, { decision: 'NOT_CONFIRM', comment: 'ні' }),
    );
    expect(await attempts()).toHaveLength(1);
  });

  it('keeps one of a review and a close', async () => {
    await reset();
    await settle(
      () => review(users.headHr),
      () => plainReject(users.admin, 'OTHER'),
    );
    const { stage } = await applicationRow();
    const [attempt] = await attempts();
    expect(
      stage === 'OFFER'
        ? attempt!.status === 'PASSED'
        : stage === 'REJECTED' && attempt!.status === 'PENDING_REVIEW',
    ).toBe(true);
    expect(await countOf(stage)).toBeGreaterThan(0);
  });

  it('keeps one of a retake and a reject', async () => {
    await reset({ status: 'FAILED' });
    await settle(
      () => retake(users.headHr),
      () => reject(users.admin),
    );
    const { stage } = await applicationRow();
    expect(await attempts()).toHaveLength(stage === 'REJECTED' ? 1 : 2);
  });

  it('never reassigns an attempt under review', async () => {
    await reset();
    const [decided, reassigned] = await Promise.allSettled([
      review(users.headHr, { decision: 'NOT_CONFIRM', comment: 'ні' }),
      assignPolygraph(
        as(users.admin),
        app.id,
        { expectedVersion: 1, hrUserId: users.hr2.id },
        randomUUID(),
      ),
    ]);
    expect(decided.status).toBe('fulfilled');
    expect(reassigned.status).toBe('rejected');
    expect(await attempts()).toMatchObject([
      { status: 'NOT_CONFIRMED', hrUserId: users.hr.id },
    ]);
  });
});

describe('no trace for other readers [D242, D243]', () => {
  const readers = [
    'admin',
    'head',
    'owner',
    'sourcer',
    'lead',
    'headHr',
  ] as const;
  const everyone = [
    ...readers,
    'bystander',
    'hr',
    'hr2',
    'foreignHeadHr',
    'foreignHr',
    'finance',
  ] as const;

  async function surfaces(actor: Actor) {
    const ctx = () => as(users[actor]);
    const reads = [
      () =>
        getApplication(ctx(), app.id).then(
          ({ polygraphDetails, ...detail }) => ({
            ...detail,
            ...(['admin', 'headHr', 'hr', 'hr2'].includes(actor)
              ? {}
              : { polygraphDetails }),
          }),
        ),
      () => getCandidateCard(ctx(), app.candidateId),
      ...HISTORY_FILTERS.map(
        (filter) => () =>
          getCandidateHistory(ctx(), app.candidateId, { filter }),
      ),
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
      () => listCandidatePage(ctx(), candidateListQuerySchema.parse({})),
      () =>
        searchCandidatePage(
          ctx(),
          candidateSearchBodySchema.parse({ q: REVIEW_NOTE, filters: {} }),
        ),
      () =>
        searchEverywhere(
          ctx(),
          globalSearchBodySchema.parse({ q: REJECT_NOTE }),
        ),
      () => getDashboardKpi(ctx()),
      () => listRejectionReasons(ctx()),
      () => listAudit(ctx(), auditQuerySchema.parse({})),
    ];
    const out: unknown[] = [];
    for (const read of reads)
      out.push(await read().catch((error: Error) => ({ refused: error.name })));
    return JSON.stringify(out);
  }

  const secretsOf = async () => {
    const results = await db.admin<{ id: string; fileId: string }[]>`
      select r.id, r.file_id as "fileId" from app.polygraph_result r
      join app.polygraph p on p.id = r.polygraph_id
      where p.application_id = ${app.id}`;
    return [
      ...NOTES,
      ...results.flatMap((row) => [row.id, row.fileId]),
      'PENDING_REVIEW',
      '"outcome"',
    ];
  };

  const expectClean = async () => {
    const secrets = await secretsOf();
    for (const actor of everyone) {
      const text = await surfaces(actor);
      expect(text, actor).not.toMatch(
        /"refused":"(?!ForbiddenError|NotFoundError|ValidationError)/,
      );
      for (const secret of secrets) expect(text, actor).not.toContain(secret);
    }
  };

  it('keeps protected review and retake data out of ordinary reads', async () => {
    await reset();
    await review(users.headHr, {
      decision: 'NOT_CONFIRM',
      comment: REVIEW_NOTE,
    });
    await expectClean();
    await retake(users.headHr, { expectedVersion: 2 });
    await expectClean();
  });

  it('stays clean and readable after a pass moves to «Офер»', async () => {
    await reset();
    await review(users.headHr, { comment: REVIEW_NOTE });
    await expectClean();
    expect(await surfaces('owner')).not.toContain(REVIEW_NOTE);
    await expect(
      getCandidateCard(as(users.owner), app.candidateId),
    ).resolves.toBeDefined();
  });

  it('shows the reason code only to readers of the application', async () => {
    await reset({ status: 'FAILED', outcome: 'FAIL' });
    await reject(users.headHr);
    await expectClean();
    for (const actor of ['finance', 'foreignHeadHr', 'foreignHr'] as const)
      expect(await surfaces(actor), actor).not.toContain(FAILED_REASON);
    expect(await surfaces('owner')).toContain(FAILED_REASON);
  });

  it('writes no comment into events, audit, keys or the change feed', async () => {
    const stored = await db.admin`select
      (select json_agg(e.payload) from app.entity_event e)::text as events,
      (select json_agg(a) from app.audit_log a)::text as audit,
      (select json_agg(k) from app.idempotency_key k)::text as keys,
      (select json_agg(c) from app.change_feed c)::text as feed`;
    const text = JSON.stringify(stored);
    for (const note of NOTES) expect(text).not.toContain(note);
  });
});
