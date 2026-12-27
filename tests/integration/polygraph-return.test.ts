import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HISTORY_FILTERS } from '../../lib/candidate-history';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { auditQuerySchema } from '../../lib/schemas/audit';
import { candidateListQuerySchema } from '../../lib/schemas/candidate';
import {
  returnPolygraphResultSchema,
  reviewPolygraphSchema,
  type PolygraphResultInput,
} from '../../lib/schemas/polygraph';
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
} from '../../server/http/errors';
import { runFilesCleanup } from '../../server/jobs/files-cleanup';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listApplicationBoard } from '../../server/services/application-board';
import { getApplication } from '../../server/services/application-read';
import { listAudit } from '../../server/services/audit';
import { listCalendar } from '../../server/services/calendar';
import { listCandidatePage } from '../../server/services/candidate';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  completeUpload,
  createUploadIntent,
} from '../../server/services/candidate-file';
import { assignPolygraph } from '../../server/services/polygraph-assign';
import { issuePolygraphFileUrl } from '../../server/services/polygraph-file';
import { recordPolygraphNoShow } from '../../server/services/polygraph-no-show';
import { rejectAfterPolygraph } from '../../server/services/polygraph-reject';
import { recordPolygraphResult } from '../../server/services/polygraph-result';
import { retakePolygraph } from '../../server/services/polygraph-retake';
import { returnPolygraphResult } from '../../server/services/polygraph-return';
import { reviewPolygraph } from '../../server/services/polygraph-review';
import { schedulePolygraph } from '../../server/services/polygraph-schedule';
import { getApplicationPolygraph } from '../../server/services/polygraph-read';
import {
  polygraphPlanningReadSchema,
  polygraphReadSchema,
} from '../../lib/schemas/polygraph-read';
import { listMyTasks } from '../../server/services/tasks';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { FakeFileStorage } from '../support/file-storage-fake';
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

const START = Date.parse(FIXED_CLOCK_ISO);
const SESSION = '2026-01-14T09:00:00Z';
const RESULT_NOTE = 'СЕКРЕТ-ВИСНОВОК-6611';
const RETURN_NOTE = 'СЕКРЕТ-ПОВЕРНЕННЯ-6612';
const FIXED_NOTE = 'СЕКРЕТ-ВИПРАВЛЕНО-6613';
const NOTES = [RESULT_NOTE, RETURN_NOTE, FIXED_NOTE];
const HOUR = 3_600_000;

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

async function reset() {
  await db.admin`delete from app.polygraph_result where polygraph_id in
    (select id from app.polygraph where application_id = ${app.id})`;
  await db.admin`delete from app.polygraph where application_id = ${app.id}`;
  await db.admin`insert into app.polygraph
    (application_id, attempt_no, status, hr_user_id, city, address, scheduled_at)
    values (${app.id}, 1, 'SCHEDULED', ${users.hr.id}, 'Тестове місто',
      'вул. Перевірочна, 7', ${SESSION})`;
  await vacancy('OPEN');
  await db.admin`update app.application set stage = 'POLYGRAPH', max_stage_reached = 5,
    version = 1, closed_at = null, closed_by = null, closed_from_stage = null,
    closed_reason_code = null, handover_due_at = null where id = ${app.id}`;
  await recountStageCounts(drizzle(db.runtime, { schema }));
}

const pdf = (label: string) => new TextEncoder().encode(`%PDF-1.7 ${label}`);

async function upload(user: User, label = 'conclusion') {
  const bytes = pdf(label);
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

const versionOf = async () =>
  (
    await db.admin<{ version: number }[]>`
      select version from app.application where id = ${app.id}`
  )[0]!.version;

const save = async (
  user: User,
  body: Partial<PolygraphResultInput> = {},
  key: string = randomUUID(),
) =>
  recordPolygraphResult(
    as(user),
    app.id,
    {
      expectedVersion: body.expectedVersion ?? (await versionOf()),
      outcome: 'PASS',
      comment: FIXED_NOTE,
      ...body,
    },
    key,
  );

const sendBack = async (
  user: User,
  body: Partial<{ comment: string; expectedVersion: number }> = {},
  key: string = randomUUID(),
) =>
  returnPolygraphResult(
    as(user),
    app.id,
    returnPolygraphResultSchema.parse({
      expectedVersion: body.expectedVersion ?? (await versionOf()),
      comment: body.comment ?? RETURN_NOTE,
    }),
    key,
  );

const review = async (
  user: User,
  decision: 'CONFIRM' | 'NOT_CONFIRM' = 'CONFIRM',
  expectedVersion?: number,
) =>
  reviewPolygraph(
    as(user),
    app.id,
    reviewPolygraphSchema.parse({
      expectedVersion: expectedVersion ?? (await versionOf()),
      decision,
      ...(decision === 'NOT_CONFIRM' ? { comment: 'ні' } : {}),
    }),
    randomUUID(),
  );

async function recorded(outcome: 'PASS' | 'FAIL' = 'PASS') {
  await reset();
  const fileId = await upload(users.hr);
  await save(users.hr, { fileId, outcome, comment: RESULT_NOTE });
  return fileId;
}

async function returned() {
  const fileId = await recorded();
  await sendBack(users.headHr);
  return fileId;
}

const attempts = () =>
  db.admin<{ id: string; attemptNo: number; status: string }[]>`
    select id, attempt_no as "attemptNo", status from app.polygraph
    where application_id = ${app.id} order by attempt_no`;

const revisions = () =>
  db.admin<
    {
      id: string;
      revisionNo: number;
      fileId: string;
      outcome: string;
      comment: string;
      returnedBy: string | null;
      returnComment: string | null;
    }[]
  >`select r.id, r.revision_no as "revisionNo", r.file_id as "fileId", r.outcome,
    r.comment, r.returned_by as "returnedBy", r.return_comment as "returnComment"
    from app.polygraph_result r join app.polygraph p on p.id = r.polygraph_id
    where p.application_id = ${app.id} order by r.revision_no`;

const urlFor = (user: User, resultId: string) =>
  issuePolygraphFileUrl(
    as(user),
    { applicationId: app.id, resultId },
    { disposition: 'attachment' },
    storage,
  );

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
beforeEach(() => {
  storage = new FakeFileStorage();
});

describe('who may return a result [POLY-05, D254]', () => {
  beforeEach(async () => {
    await recorded();
  });

  it.each(['admin', 'headHr'] as const)('is allowed for %s', async (actor) => {
    await expect(sendBack(users[actor])).resolves.toMatchObject({
      stage: 'POLYGRAPH',
      version: 3,
    });
  });

  it.each([
    'head',
    'owner',
    'sourcer',
    'bystander',
    'lead',
    'hr',
    'hr2',
    'foreignHr',
  ] as const)('is forbidden for %s', async (actor) => {
    await expect(sendBack(users[actor])).rejects.toBeInstanceOf(ForbiddenError);
    expect(await attempts()).toMatchObject([{ status: 'PENDING_REVIEW' }]);
  });

  it.each(['finance', 'foreignHeadHr'] as const)(
    'is not found for %s',
    async (actor) => {
      await expect(sendBack(users[actor])).rejects.toBeInstanceOf(
        NotFoundError,
      );
      expect(await versionOf()).toBe(2);
    },
  );

  it('counts the right held in this vertical only', async () => {
    const elsewhere = await multi(
      ['HR', app.verticalId],
      ['HEAD_HR', otherVerticalId],
    );
    await expect(sendBack(elsewhere)).rejects.toBeInstanceOf(ForbiddenError);
    const here = await multi(
      ['RECRUITER', app.verticalId],
      ['HEAD_HR', app.verticalId],
      ['HEAD_HR', otherVerticalId],
    );
    await expect(sendBack(here)).resolves.toMatchObject({ version: 3 });
  });
});

describe('return [POLY-05, T14e]', () => {
  beforeEach(async () => {
    await recorded();
  });

  it('keeps the attempt and revision and leaves a trail without the comment', async () => {
    const [before] = await attempts();
    await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
    const dto = await sendBack(users.headHr);
    expect(dto).toMatchObject({ stage: 'POLYGRAPH', version: 3 });
    expect(JSON.stringify(dto)).not.toMatch(/СЕКРЕТ|RETURNED|PASS/);
    expect(await attempts()).toEqual([
      { id: before!.id, attemptNo: 1, status: 'RESULT_RETURNED' },
    ]);
    expect(await revisions()).toMatchObject([
      {
        revisionNo: 1,
        outcome: 'PASS',
        comment: RESULT_NOTE,
        returnedBy: users.headHr.id,
        returnComment: RETURN_NOTE,
      },
    ]);
    const [event] =
      await db.admin`select e.payload, e.sensitivity, p.data as pii
      from app.entity_event e left join app.entity_event_pii p on p.event_id = e.id
      where e.application_id = ${app.id} and e.type = 'polygraph.result_returned'
      order by e.id desc limit 1`;
    expect(event).toEqual({
      sensitivity: 'GENERAL',
      pii: null,
      payload: {
        v: 1,
        polygraphId: before!.id,
        attemptNo: 1,
        recipientUserIds: [users.hr.id],
      },
    });
    const [audit] = await db.admin`select before, after, details
      from app.audit_log where action = 'polygraph.result_returned'
      order by id desc limit 1`;
    expect(audit).toEqual({
      before: null,
      after: null,
      details: {
        attemptNo: 1,
        fields: ['returned_by', 'returned_at', 'return_comment'],
      },
    });
    expect(
      await db.admin`select kind from app.change_feed where entity_id = ${app.id}`,
    ).toEqual([{ kind: 'polygraph_changed' }]);
    expect(
      await db.admin`select distinct operation from app.idempotency_key
        where operation = 'polygraph.return'`,
    ).toHaveLength(1);
  });

  const addresseesOfReturn = async () => {
    const [event] = await db.admin<
      { payload: { recipientUserIds?: string[] } }[]
    >`select payload from app.entity_event
      where application_id = ${app.id} and type = 'polygraph.result_returned'
      order by id desc limit 1`;
    return event!.payload.recipientUserIds;
  };

  const recordedBy = async (recorder: User) => {
    await reset();
    await save(recorder, { fileId: await upload(recorder) });
  };

  it.each(['hr2', 'headHr'] as const)(
    'tells the assigned HR when %s recorded',
    async (actor) => {
      await recordedBy(users[actor]);
      await sendBack(users.headHr);
      expect(await addresseesOfReturn()).toEqual([users.hr.id]);
    },
  );

  it('still tells the assigned HR when the recorder is inactive', async () => {
    const recorder = await addUser(db, 'HR', app.verticalId);
    await recordedBy(recorder);
    await db.admin`update app.app_user set is_active = false, deactivated_at = now()
      where id = ${recorder.id}`;
    await sendBack(users.headHr);
    expect(await addresseesOfReturn()).toEqual([users.hr.id]);
  });

  it.each(['ON_HOLD', 'FILLED', 'CANCELLED'])(
    'works on a %s vacancy',
    async (status) => {
      await vacancy(status);
      await expect(sendBack(users.headHr)).resolves.toMatchObject({
        version: 3,
      });
    },
  );

  it.each(['CONFIRM', 'NOT_CONFIRM'] as const)(
    'is impossible after %s',
    async (decision) => {
      await review(users.headHr, decision);
      await expect(sendBack(users.headHr)).rejects.toBeInstanceOf(
        InvalidTransitionError,
      );
      expect((await revisions())[0]!.returnComment).toBeNull();
    },
  );

  it('blocks every decision and a second return until HR saves again', async () => {
    await sendBack(users.headHr);
    const expectedVersion = await versionOf();
    const calls = [
      () => sendBack(users.headHr),
      () => review(users.headHr),
      () => review(users.headHr, 'NOT_CONFIRM'),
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
      () =>
        recordPolygraphNoShow(
          as(users.hr),
          app.id,
          { expectedVersion, comment: 'x' },
          randomUUID(),
        ),
      () =>
        schedulePolygraph(
          as(users.hr),
          app.id,
          {
            expectedVersion,
            city: 'Місто',
            address: 'Адреса',
            scheduledAt: '2090-01-01T00:00:00Z',
          },
          randomUUID(),
        ),
    ];
    for (const call of calls)
      await expect(call()).rejects.toBeInstanceOf(InvalidTransitionError);
    expect(await versionOf()).toBe(expectedVersion);
  });

  it('lets the Head HR hand a returned attempt to another HR', async () => {
    await sendBack(users.headHr);
    await assignPolygraph(
      as(users.headHr),
      app.id,
      { expectedVersion: 3, hrUserId: users.hr2.id },
      randomUUID(),
    );
    await expect(save(users.hr2)).resolves.toMatchObject({ version: 5 });
  });

  it('replays by key, refuses a reused key, a stale version and a lost role', async () => {
    const gone = await addUser(db, 'HEAD_HR', app.verticalId);
    const key = randomUUID();
    await expect(sendBack(gone, { expectedVersion: 1 })).rejects.toMatchObject({
      code: 'STALE_STATE',
    });
    const first = await sendBack(gone, { expectedVersion: 2 }, key);
    expect(await sendBack(gone, { expectedVersion: 2 }, key)).toEqual(first);
    await expect(
      sendBack(gone, { expectedVersion: 2, comment: 'інше' }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(await versionOf()).toBe(3);
    await db.admin`delete from app.user_role where user_id = ${gone.id}`;
    await expect(
      sendBack(gone, { expectedVersion: 2 }, key),
    ).rejects.toBeInstanceOf(NotFoundError);
    const [stored] = await db.admin<{ hash: string }[]>`
      select request_hash as hash from app.idempotency_key where key = ${key}`;
    expect(stored!.hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('corrected result [POLY-03, T13, D254]', () => {
  it.each(['admin', 'headHr', 'hr', 'hr2'] as const)(
    'is saved by %s without a new file',
    async (actor) => {
      const fileId = await returned();
      await expect(
        save(users[actor], { outcome: 'FAIL' }),
      ).resolves.toMatchObject({ stage: 'POLYGRAPH', version: 4 });
      expect(await attempts()).toMatchObject([{ status: 'PENDING_REVIEW' }]);
      expect(await revisions()).toMatchObject([
        { revisionNo: 1, outcome: 'PASS', comment: RESULT_NOTE, fileId },
        {
          revisionNo: 2,
          outcome: 'FAIL',
          comment: FIXED_NOTE,
          fileId,
          returnedBy: null,
        },
      ]);
      const [audit] = await db.admin`select details from app.audit_log
        where action = 'polygraph.result_recorded' order by id desc limit 1`;
      expect(audit).toEqual({
        details: {
          attemptNo: 1,
          revisionNo: 2,
          fields: ['outcome', 'comment'],
        },
      });
    },
  );

  it.each([
    'head',
    'owner',
    'sourcer',
    'bystander',
    'lead',
    'foreignHr',
    'finance',
    'foreignHeadHr',
  ] as const)('is refused to %s', async (actor) => {
    await returned();
    await expect(save(users[actor])).rejects.toBeInstanceOf(
      ['finance', 'foreignHeadHr', 'foreignHr'].includes(actor)
        ? NotFoundError
        : ForbiddenError,
    );
    expect(await revisions()).toHaveLength(1);
  });

  it('takes a new file of the caller and refuses a used one', async () => {
    const first = await returned();
    await expect(save(users.hr, { fileId: first })).rejects.toMatchObject({
      code: 'FILE_NOT_READY',
    });
    const other = await upload(users.headHr, 'other');
    await expect(save(users.hr, { fileId: other })).rejects.toMatchObject({
      code: 'FILE_NOT_READY',
    });
    const second = await upload(users.hr, 'second');
    await save(users.hr, { fileId: second });
    expect((await revisions()).map((row) => row.fileId)).toEqual([
      first,
      second,
    ]);
  });

  it('repeats return and correction, then confirms and allows a retake', async () => {
    const first = await returned();
    const second = await upload(users.hr, 'second');
    await save(users.hr, { fileId: second });
    await sendBack(users.admin);
    await save(users.hr, { outcome: 'FAIL' });
    expect((await revisions()).map((row) => row.fileId)).toEqual([
      first,
      second,
      second,
    ]);
    await review(users.headHr);
    expect(await attempts()).toMatchObject([{ status: 'FAILED' }]);
    await expect(sendBack(users.headHr)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
    await retakePolygraph(
      as(users.headHr),
      app.id,
      {
        expectedVersion: await versionOf(),
        hrUserId: users.hr.id,
        comment: 'ще раз',
      },
      randomUUID(),
    );
    expect(await attempts()).toMatchObject([
      { attemptNo: 1, status: 'FAILED' },
      { attemptNo: 2, status: 'ASSIGNED' },
    ]);
  });
});

describe('every saved file stays [POLY-04, D254]', () => {
  it('serves both files to Head HR, HR and Admin only and re-checks access', async () => {
    await returned();
    await save(users.hr, { fileId: await upload(users.hr, 'second') });
    const rows = await revisions();
    for (const { id } of rows) {
      for (const actor of ['admin', 'headHr', 'hr', 'hr2'] as const)
        await expect(urlFor(users[actor], id)).resolves.toBeDefined();
      for (const actor of [
        'head',
        'owner',
        'sourcer',
        'bystander',
        'lead',
        'finance',
        'foreignHeadHr',
        'foreignHr',
      ] as const)
        await expect(urlFor(users[actor], id)).rejects.toBeInstanceOf(
          NotFoundError,
        );
    }
    const gone = await addUser(db, 'HR', app.verticalId);
    await expect(urlFor(gone, rows[0]!.id)).resolves.toBeDefined();
    await db.admin`delete from app.user_role where user_id = ${gone.id}`;
    await expect(
      urlFor({ id: gone.id, roles: [] }, rows[0]!.id),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('cleanup removes the unused upload and keeps every referenced file', async () => {
    const first = await returned();
    const second = await upload(users.hr, 'second');
    const unused = await upload(users.hr, 'unused');
    await save(users.hr, { fileId: second });
    await db.admin`delete from app.job_run`;
    const [{ latest }] = await db.admin<[{ latest: Date }]>`
      select max(created_at) as latest from app.file_object`;
    await runFilesCleanup(
      drizzle(db.runtime, { schema }),
      fixedClock(new Date(latest.getTime() + 25 * HOUR)),
      storage,
    );
    const status = async (id: string) =>
      (
        await db.admin<{ status: string }[]>`
          select status from app.file_object where id = ${id}`
      )[0]!.status;
    expect(await status(first)).toBe('READY');
    expect(await status(second)).toBe('READY');
    expect(await status(unused)).toBe('PURGED');
    for (const { id } of await revisions())
      await expect(urlFor(users.hr, id)).resolves.toBeDefined();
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
    const { reason } = failed as PromiseRejectedResult;
    expect(reason).toBeInstanceOf(ConflictError);
    expect(reason).toMatchObject({ code: 'STALE_STATE' });
  };

  it('keeps one of a return and a confirm', async () => {
    await recorded();
    await settle(
      () => sendBack(users.headHr, { expectedVersion: 2 }),
      () => review(users.admin, 'CONFIRM', 2),
    );
    expect(await versionOf()).toBe(3);
    const [attempt] = await attempts();
    const [revision] = await revisions();
    expect([attempt!.status, revision!.returnedBy !== null]).toEqual(
      attempt!.status === 'PASSED'
        ? ['PASSED', false]
        : ['RESULT_RETURNED', true],
    );
  });

  it('keeps one of two returns', async () => {
    await recorded();
    await settle(
      () => sendBack(users.headHr, { expectedVersion: 2 }),
      () => sendBack(users.admin, { expectedVersion: 2 }),
    );
    expect(await versionOf()).toBe(3);
    expect(await revisions()).toHaveLength(1);
  });

  it('keeps one of a corrected result and a return', async () => {
    await returned();
    const [saved, again] = await Promise.allSettled([
      save(users.hr, { expectedVersion: 3 }),
      sendBack(users.headHr, { expectedVersion: 3 }),
    ]);
    expect(saved.status).toBe('fulfilled');
    expect(again.status).toBe('rejected');
    expect(['STALE_STATE', 'INVALID_TRANSITION']).toContain(
      (again as PromiseRejectedResult).reason.code,
    );
    expect(await versionOf()).toBe(4);
    expect(await revisions()).toHaveLength(2);
  });

  it('keeps one of two corrected results with and without a new file', async () => {
    await returned();
    const fileId = await upload(users.hr, 'second');
    await settle(
      () => save(users.hr, { expectedVersion: 3, fileId }),
      () => save(users.headHr, { expectedVersion: 3, outcome: 'FAIL' }),
    );
    expect(await revisions()).toHaveLength(2);
  });
});

describe('a return leaves no trace for other readers [D242, D258]', () => {
  const others = ['head', 'owner', 'sourcer', 'bystander', 'lead'] as const;

  async function surfaces(actor: Actor) {
    const ctx = () => as(users[actor], new Date(START + 10 * HOUR));
    const reads = [
      () => getApplication(ctx(), app.id),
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
      () => listAudit(ctx(), auditQuerySchema.parse({})),
    ];
    const out: unknown[] = [];
    for (const read of reads)
      out.push(await read().catch((error: Error) => ({ refused: error.name })));
    return JSON.stringify(out)
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T')
      .replace(/"version":\d+/g, '"version":0')
      .replace(/"nextCursor":"[^"]+"/g, '"nextCursor":"present"');
  }

  it('shows recruiters and Team Lead the same as before the return', async () => {
    await recorded();
    const before = new Map<Actor, string>();
    for (const actor of others) before.set(actor, await surfaces(actor));
    await sendBack(users.headHr);
    for (const actor of others) {
      const text = await surfaces(actor);
      expect(text.replaceAll('AWAITING_REVIEW', 'AWAITING_RESULT'), actor).toBe(
        before.get(actor)?.replaceAll('AWAITING_REVIEW', 'AWAITING_RESULT'),
      );
      for (const note of NOTES) expect(text, actor).not.toContain(note);
      expect(text, actor).not.toMatch(/result_returned|RETURNED|"outcome"/);
    }
  });

  it('writes no comment into events, audit, keys or the change feed', async () => {
    await returned();
    await save(users.hr);
    const stored = await db.admin`select
      (select json_agg(e) from app.entity_event e)::text as events,
      (select json_agg(p) from app.entity_event_pii p)::text as pii,
      (select json_agg(a) from app.audit_log a)::text as audit,
      (select json_agg(k) from app.idempotency_key k)::text as keys,
      (select json_agg(c) from app.change_feed c)::text as feed`;
    const text = JSON.stringify(stored);
    for (const note of NOTES) expect(text).not.toContain(note);
  });
});

describe('polygraph read projection [POLY-05, HIST-02, D254, D258]', () => {
  it('opts into scheduling prefill and row-authorized ready messages [POLY-02, D244]', async () => {
    await reset();
    const scheduledAt = new Date(START + 86_400_000).toISOString();
    const locationId = randomUUID();
    await db.admin`insert into app.polygraph_location (id, name, city, address, directions)
      values (${locationId}, 'Planning place', 'Planning city', 'Planning address', 'Planning directions')`;
    await db.admin`update app.polygraph set scheduled_at = ${scheduledAt}, location_id = ${locationId},
      city = 'Planning city', address = 'Planning address', directions = 'Planning directions'
      where application_id = ${app.id}`;
    for (const actor of [
      'admin',
      'headHr',
      'hr',
      'hr2',
      'head',
      'owner',
      'sourcer',
      'lead',
    ] as const) {
      const ctx = as(users[actor]);
      const legacy = await getApplicationPolygraph(ctx, app.id);
      expect(polygraphReadSchema.safeParse(legacy).success).toBe(true);
      expect(legacy).not.toHaveProperty('schedule');
      expect(legacy).not.toHaveProperty('message');
      const read = polygraphPlanningReadSchema.parse(
        await getApplicationPolygraph(ctx, app.id, true),
      );
      const scheduler = ['admin', 'headHr', 'hr', 'hr2'].includes(actor);
      expect(Boolean(read.schedule), actor).toBe(scheduler);
      if (scheduler)
        expect(read.schedule).toEqual({
          locationId,
          city: 'Planning city',
          address: 'Planning address',
          scheduledAt,
        });
      expect(Boolean(read.message), actor).toBe(
        !['sourcer', 'lead'].includes(actor),
      );
      if (read.message)
        expect(read.message).toEqual({
          kind: 'INVITATION',
          scheduledAt,
          city: 'Planning city',
          address: 'Planning address',
          directions: 'Planning directions',
        });
      expect(read.latest).not.toHaveProperty('locationId');
      expect(read.latest).not.toHaveProperty('rescheduledAt');
      expect((await getApplication(ctx, app.id)).polygraphDetails).toEqual(
        legacy,
      );
    }
    for (const actor of [
      'bystander',
      'finance',
      'foreignHr',
      'foreignHeadHr',
    ] as const)
      await expect(
        getApplicationPolygraph(as(users[actor]), app.id, true),
      ).rejects.toBeInstanceOf(NotFoundError);
    const mixed = await multi(
      ['HEAD_RECRUITER', app.verticalId],
      ['HR', otherVerticalId],
    );
    const read = await getApplicationPolygraph(as(mixed), app.id, true);
    expect(read).not.toHaveProperty('schedule');
    expect(read.message?.kind).toBe('INVITATION');
    await db.admin`update app.polygraph set rescheduled_at = ${FIXED_CLOCK_ISO} where application_id = ${app.id}`;
    expect(
      (await getApplicationPolygraph(as(users.owner), app.id, true)).message
        ?.kind,
    ).toBe('RESCHEDULED');
    await db.admin`update app.polygraph_location set address = 'Changed address' where id = ${locationId}`;
    expect(
      (await getApplicationPolygraph(as(users.owner), app.id, true)).message
        ?.directions,
    ).toBeNull();
  });

  it('gates planning at the start and by attempt, stage and vacancy [D240, D248]', async () => {
    await reset();
    const scheduledAt = new Date(START + 86_400_000);
    await db.admin`update app.polygraph set scheduled_at = ${scheduledAt.toISOString()} where application_id = ${app.id}`;
    const read = (at = new Date(START)) =>
      getApplicationPolygraph(as(users.hr, at), app.id, true);
    for (const status of ['OPEN', 'ON_HOLD', 'FILLED']) {
      await vacancy(status);
      expect(await read()).toHaveProperty('schedule');
      expect(await read()).toHaveProperty('message');
    }
    await vacancy('CANCELLED');
    expect(await read()).not.toHaveProperty('schedule');
    expect(await read()).not.toHaveProperty('message');
    await vacancy('OPEN');
    for (const at of [scheduledAt, new Date(scheduledAt.getTime() + 1)]) {
      expect(await read(at)).not.toHaveProperty('schedule');
      expect(await read(at)).not.toHaveProperty('message');
    }
    await db.admin`update app.polygraph set status = 'NO_SHOW', no_show_comment = 'No show' where application_id = ${app.id}`;
    expect(await read()).toHaveProperty('schedule');
    expect(await read()).not.toHaveProperty('message');
    await db.admin`update app.application set stage = 'IN_WORK' where id = ${app.id}`;
    expect(await read()).not.toHaveProperty('schedule');
    expect(await read()).not.toHaveProperty('message');
  });

  it('restricts returned revisions per reader and keeps the stepper neutral', async () => {
    const fileId = await returned();
    for (const actor of ['admin', 'headHr', 'hr', 'hr2'] as const) {
      const read = polygraphReadSchema.parse(
        await getApplicationPolygraph(as(users[actor]), app.id),
      );
      expect(read.latest).toMatchObject({
        state: 'RETURNED',
        status: 'RESULT_RETURNED',
        revisions: [
          { fileId, comment: RESULT_NOTE, returnComment: RETURN_NOTE },
        ],
      });
      expect(read.attempts).toHaveLength(1);
      expect(read.actions).toContain('RESULT');
    }
    for (const actor of ['head', 'owner', 'sourcer', 'lead'] as const) {
      const read = await getApplicationPolygraph(as(users[actor]), app.id);
      expect(read.latest).toMatchObject({
        state: 'AWAITING_RESULT',
        scheduledAt: new Date(SESSION).toISOString(),
      });
      expect(Object.keys(read.latest!).sort()).toEqual(
        [
          'state',
          'scheduledAt',
          'hrName',
          'city',
          'address',
          'directions',
        ].sort(),
      );
      expect(read).not.toHaveProperty('attempts');
      expect(read.actions).toEqual([]);
      const detail = await getApplication(as(users[actor]), app.id);
      expect(detail.polygraphDetails).toEqual(read);
      expect(detail.polygraph).toEqual({
        state: 'AWAITING_RESULT',
        scheduledAt: new Date(SESSION).toISOString(),
      });
      const card = await getCandidateCard(as(users[actor]), app.candidateId);
      expect(
        card.applications.find((item) => item.id === app.id)?.polygraph,
      ).toEqual(detail.polygraph);
    }
    for (const actor of [
      'bystander',
      'finance',
      'foreignHr',
      'foreignHeadHr',
    ] as const)
      await expect(
        getApplicationPolygraph(as(users[actor]), app.id),
      ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('names the author of a saved conclusion only to restricted readers [POLY-05]', async () => {
    await returned();
    const author = async (actor: Actor) => {
      const read = polygraphReadSchema.parse(
        await getApplicationPolygraph(as(users[actor]), app.id),
      );
      return read.latest!.revisions![0]!;
    };
    for (const actor of ['admin', 'headHr', 'hr', 'hr2'] as const)
      expect(await author(actor)).toMatchObject({
        recordedByName: 'Учасник hr',
        recordedByActive: true,
      });
    for (const actor of ['head', 'owner', 'sourcer', 'lead'] as const) {
      const detail = await getApplication(as(users[actor]), app.id);
      expect(JSON.stringify(detail)).not.toContain('recordedBy');
      expect(
        JSON.stringify(await getApplicationPolygraph(as(users[actor]), app.id)),
      ).not.toContain('recordedBy');
    }
    await db.admin`update app.app_user set is_active = false, deactivated_at = now() where id = ${users.hr.id}`;
    try {
      expect(await author('headHr')).toMatchObject({
        recordedByName: 'Учасник hr',
        recordedByActive: false,
      });
    } finally {
      await db.admin`update app.app_user set is_active = true, deactivated_at = null where id = ${users.hr.id}`;
    }
  });

  it('uses the protected permission on this row for mixed roles', async () => {
    await returned();
    const elsewhere = await multi(
      ['HEAD_RECRUITER', app.verticalId],
      ['HR', otherVerticalId],
    );
    const ordinary = await getApplicationPolygraph(as(elsewhere), app.id);
    expect(ordinary.latest).toMatchObject({ state: 'AWAITING_RESULT' });
    expect(ordinary.latest).not.toHaveProperty('revisions');
    expect(ordinary).not.toHaveProperty('attempts');
    const here = await multi(
      ['HEAD_RECRUITER', otherVerticalId],
      ['HR', app.verticalId],
    );
    expect(
      (await getApplicationPolygraph(as(here), app.id)).latest,
    ).toMatchObject({ state: 'RETURNED', status: 'RESULT_RETURNED' });
  });

  it('shows the result after a decision and all attempts only to authorized HR', async () => {
    await returned();
    const secondFile = await upload(users.hr, 'read-second');
    await save(users.hr, { fileId: secondFile, outcome: 'FAIL' });
    for (const actor of ['head', 'owner', 'lead'] as const) {
      const read = await getApplicationPolygraph(as(users[actor]), app.id);
      expect(read.latest).not.toHaveProperty('result');
      expect(JSON.stringify(read)).not.toContain(secondFile);
    }
    await review(users.headHr);
    expect(
      (await getApplicationPolygraph(as(users.owner), app.id)).latest,
    ).toMatchObject({ state: 'DECIDED', result: 'FAILED' });
    await retakePolygraph(
      as(users.headHr),
      app.id,
      {
        expectedVersion: await versionOf(),
        hrUserId: users.hr.id,
        comment: 'RETAKE-PRIVATE-READ-771',
      },
      randomUUID(),
    );
    const restricted = await getApplicationPolygraph(as(users.hr), app.id);
    expect(restricted.attempts).toHaveLength(2);
    expect(restricted.attempts?.[1]?.revisions).toHaveLength(2);
    expect(JSON.stringify(restricted)).not.toContain('RETAKE-PRIVATE-READ-771');
    const ordinary = await getApplicationPolygraph(as(users.owner), app.id);
    expect(ordinary.latest).toMatchObject({ state: 'ASSIGNED' });
    expect(ordinary.latest).not.toHaveProperty('result');
    expect(ordinary).not.toHaveProperty('attempts');
  });

  it('returns directions only while saved city and address match the catalogue', async () => {
    await reset();
    const locationId = randomUUID();
    await db.admin`insert into app.polygraph_location (id, name, city, address, directions)
      values (${locationId}, 'Read location', 'Read city', 'Read address', 'Catalogue directions')`;
    await db.admin`update app.polygraph set location_id = ${locationId}, city = 'Read city', address = 'Read address', directions = 'Saved directions' where application_id = ${app.id}`;
    const directions = async () =>
      (await getApplicationPolygraph(as(users.owner), app.id)).latest
        ?.directions;
    expect(await directions()).toBe('Saved directions');
    await db.admin`update app.polygraph_location set city = 'Other city' where id = ${locationId}`;
    expect(await directions()).toBeNull();
    await db.admin`update app.polygraph_location set city = 'Read city', address = 'Other address' where id = ${locationId}`;
    expect(await directions()).toBeNull();
  });
});
