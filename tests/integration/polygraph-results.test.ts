import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { POLYGRAPH_FILE_MAX_BYTES } from '../../lib/polygraph-options';
import type { PolygraphResultInput } from '../../lib/schemas/polygraph';
import type { BuiltinRole } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { runFilesCleanup } from '../../server/jobs/files-cleanup';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listApplicationBoard } from '../../server/services/application-board';
import { getApplication } from '../../server/services/application-read';
import { listCalendar } from '../../server/services/calendar';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  completeUpload,
  createUploadIntent,
  issueFileUrl,
} from '../../server/services/candidate-file';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { issuePolygraphFileUrl } from '../../server/services/polygraph-file';
import { recordPolygraphResult } from '../../server/services/polygraph-result';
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
let second: App;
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

const writers: readonly Actor[] = ['admin', 'headHr', 'hr'];
const forbidden: readonly Actor[] = ['head', 'owner', 'sourcer', 'lead'];
const hidden: readonly Actor[] = ['finance', 'foreignHeadHr', 'foreignHr'];

const START = Date.parse(FIXED_CLOCK_ISO);
const SESSION = '2026-01-14T09:00:00Z';
const COMMENT = 'СЕКРЕТНИЙ-ВИСНОВОК-5512';
const PDF = new TextEncoder().encode('%PDF-1.7 conclusion');
const HOUR = 3_600_000;

let tick = 0;
const nextTime = () => new Date(START + ++tick * 120_000);
const as = (user: User, at: Date = nextTime()) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(at),
});

async function reset(
  target: App = app,
  status = 'SCHEDULED',
  scheduledAt = SESSION,
) {
  await db.admin`delete from app.polygraph_result where polygraph_id in
    (select id from app.polygraph where application_id = ${target.id})`;
  await db.admin`delete from app.polygraph where application_id = ${target.id}`;
  await db.admin`insert into app.polygraph
    (application_id, attempt_no, status, hr_user_id, city, address, scheduled_at)
    values (${target.id}, 1, ${status}, ${users.hr.id}, 'Тестове місто',
      'вул. Перевірочна, 7', ${scheduledAt})`;
  await db.admin`update app.application set stage = 'POLYGRAPH', max_stage_reached = 5,
    version = 1, closed_at = null, closed_by = null, closed_from_stage = null,
    closed_reason_code = null where id = ${target.id}`;
  await recountStageCounts(drizzle(db.runtime, { schema }));
}

const attemptOf = async (target: App = app) =>
  (
    await db.admin<{ id: string; status: string }[]>`
      select id, status from app.polygraph where application_id = ${target.id}
      order by attempt_no desc limit 1`
  )[0]!;

const revisions = () =>
  db.admin<
    { id: string; revisionNo: number; fileId: string; outcome: string }[]
  >`select r.id, r.revision_no as "revisionNo", r.file_id as "fileId", r.outcome
    from app.polygraph_result r join app.polygraph p on p.id = r.polygraph_id
    where p.application_id = ${app.id} order by r.revision_no`;

const fileRow = async (id: string) =>
  (
    await db.admin<
      {
        status: string;
        bucket: string;
        ownerType: string;
        ownerId: string;
        name: string | null;
        key: string;
        createdAt: Date;
      }[]
    >`select status, bucket, owner_type as "ownerType", owner_id as "ownerId",
      original_filename as name, storage_key as key, created_at as "createdAt"
      from app.file_object where id = ${id}`
  )[0]!;

const intentBody = (
  over: Partial<{
    entityId: string;
    filename: string;
    size: number;
    mime: string;
  }> = {},
) => ({
  purpose: 'polygraph' as const,
  entityType: 'application' as const,
  entityId: app.id,
  filename: 'Висновок Петренко.pdf',
  size: PDF.length,
  mime: 'application/pdf',
  ...over,
});

const intent = (user: User, over: Parameters<typeof intentBody>[0] = {}) =>
  createUploadIntent(as(user), intentBody(over), storage);

async function put(fileId: string, bytes: Uint8Array = PDF) {
  const file = await fileRow(fileId);
  storage.put(file.bucket, file.key, bytes);
}

async function upload(user: User, over: { entityId?: string } = {}) {
  const { fileId } = await intent(user, over);
  await put(fileId);
  await completeUpload(as(user), fileId, storage);
  return fileId;
}

const save = (
  user: User,
  body: Partial<PolygraphResultInput> = {},
  key: string = randomUUID(),
  target: App = app,
) =>
  recordPolygraphResult(
    as(user),
    target.id,
    { expectedVersion: 1, outcome: 'PASS', comment: COMMENT, ...body },
    key,
  );

const urlFor = (
  user: User,
  resultId: string,
  disposition: 'inline' | 'attachment' = 'attachment',
  applicationId = app.id,
) =>
  issuePolygraphFileUrl(
    as(user),
    { applicationId, resultId },
    { disposition },
    storage,
  );

const errorsOf = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).errors;
};

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'POLYGRAPH');
  second = await pickApplication(db, 'TL_INTERVIEW', [app.id], app.verticalId);
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const role = ROLE_OF[actor];
    const verticalId =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? vertical!.id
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
  storage = new FakeFileStorage();
  await reset();
});

describe('who may upload and record [POLY-03]', () => {
  it.each(writers)('allows %s from intent to result', async (actor) => {
    const fileId = await upload(users[actor]);
    await expect(save(users[actor], { fileId })).resolves.toMatchObject({
      stage: 'POLYGRAPH',
      version: 2,
    });
    expect(await attemptOf()).toMatchObject({ status: 'PENDING_REVIEW' });
  });

  it.each(forbidden)('forbids %s before anything is read', async (actor) => {
    const fileId = await upload(users.hr);
    await expect(intent(users[actor])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      completeUpload(as(users[actor]), fileId, storage),
    ).rejects.toBeInstanceOf(actor === 'lead' ? ForbiddenError : NotFoundError);
    await expect(save(users[actor], { fileId })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await revisions()).toEqual([]);
  });

  it.each(hidden)('hides the application from %s', async (actor) => {
    const fileId = await upload(users.hr);
    await expect(intent(users[actor])).rejects.toBeInstanceOf(NotFoundError);
    await expect(save(users[actor], { fileId })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await revisions()).toEqual([]);
  });
});

describe('upload checks [ADR-028 §8]', () => {
  it('stores a neutral file of the attempt and never the client name', async () => {
    const { fileId, contentType } = await intent(users.hr);
    expect(contentType).toBe('application/pdf');
    expect(await fileRow(fileId)).toMatchObject({
      status: 'PENDING',
      bucket: 'polygraph',
      ownerType: 'polygraph',
      ownerId: (await attemptOf()).id,
      name: 'result.pdf',
    });
  });

  it('refuses a wrong name, type or size', async () => {
    for (const [over, path, code] of [
      [{ filename: 'a.docx' }, 'body.filename', 'type_not_allowed'],
      [{ mime: 'image/png' }, 'body.mime', 'mime_mismatch'],
      [{ size: POLYGRAPH_FILE_MAX_BYTES + 1 }, 'body.size', 'too_large'],
    ] as const)
      expect(await errorsOf(intent(users.hr, over))).toEqual([{ path, code }]);
  });

  it.each([
    ['not a PDF', new TextEncoder().encode('PK\u0003\u0004 renamed archive!')],
    ['of another size', new TextEncoder().encode('%PDF-1.7 short')],
  ])('rejects and removes content that is %s', async (_, bytes) => {
    const { fileId } = await intent(users.hr);
    await put(fileId, bytes);
    await expect(
      completeUpload(as(users.hr), fileId, storage),
    ).rejects.toMatchObject({ code: 'FILE_CONTENT_MISMATCH' });
    const file = await fileRow(fileId);
    expect(file.status).toBe('REJECTED');
    expect(storage.objects.has(`polygraph/${file.key}`)).toBe(false);
  });

  it('needs the object, completes once and adds no event', async () => {
    const before =
      await db.admin`select count(*)::int as n from app.entity_event`;
    const { fileId } = await intent(users.hr);
    await expect(
      completeUpload(as(users.hr), fileId, storage),
    ).rejects.toMatchObject({ code: 'UPLOAD_MISSING' });
    await put(fileId);
    await expect(
      completeUpload(as(users.hr), fileId, storage),
    ).resolves.toEqual({ fileId, kind: 'POLYGRAPH' });
    await expect(
      completeUpload(as(users.hr), fileId, storage),
    ).rejects.toMatchObject({ code: 'FILE_NOT_PENDING' });
    expect(
      await db.admin`select count(*)::int as n from app.entity_event`,
    ).toEqual(before);
  });

  it('lets only the uploader complete', async () => {
    const { fileId } = await intent(users.hr);
    await put(fileId);
    await expect(
      completeUpload(as(users.headHr), fileId, storage),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      completeUpload(as(users.admin), fileId, storage),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('is ready only after the session start', async () => {
    await reset(app, 'SCHEDULED', '2030-01-01T10:00:00Z');
    await expect(intent(users.hr)).rejects.toMatchObject({
      code: 'POLYGRAPH_NOT_STARTED',
    });
    await expect(
      save(users.hr, { fileId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'POLYGRAPH_NOT_STARTED' });
    await reset(app, 'ASSIGNED');
    await expect(intent(users.hr)).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
    await expect(
      save(users.hr, { fileId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
  });
});

describe('recording a result [POLY-03, T13]', () => {
  it('writes one revision, the event, audit and change feed without the outcome', async () => {
    const fileId = await upload(users.hr);
    await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
    const dto = await save(users.hr, { fileId, outcome: 'FAIL' });
    expect(JSON.stringify(dto)).not.toMatch(/FAIL|PENDING_REVIEW|СЕКРЕТНИЙ/);
    expect(await revisions()).toEqual([
      { id: expect.any(String), revisionNo: 1, fileId, outcome: 'FAIL' },
    ]);
    const attempt = await attemptOf();
    const [event] = await db.admin<
      { payload: unknown; sensitivity: string }[]
    >`select payload, sensitivity from app.entity_event
      where application_id = ${app.id} and type = 'polygraph.result_recorded'
      order by id desc limit 1`;
    expect(event).toEqual({
      sensitivity: 'GENERAL',
      payload: {
        v: 1,
        polygraphId: attempt.id,
        attemptNo: 1,
        recipientUserIds: expect.arrayContaining([users.headHr.id]),
      },
    });
    const [audit] = await db.admin`select before, after, details
      from app.audit_log where action = 'polygraph.result_recorded'
      order by id desc limit 1`;
    expect(audit).toEqual({
      before: null,
      after: null,
      details: {
        attemptNo: 1,
        revisionNo: 1,
        fields: ['outcome', 'comment', 'file_id'],
      },
    });
    expect(
      await db.admin`select entity_type as type, kind from app.change_feed
        where entity_id = ${app.id}`,
    ).toEqual([{ type: 'application', kind: 'polygraph_changed' }]);
    expect(
      await db.admin`select operation from app.idempotency_key
        where operation like 'polygraph.result%' group by operation`,
    ).toEqual([{ operation: 'polygraph.result' }]);
  });

  it('requires a file', async () => {
    expect(await errorsOf(save(users.hr))).toEqual([
      { path: 'body.fileId', code: 'FILE_REQUIRED' },
    ]);
  });

  it('refuses every file that is not this attempt upload of this person', async () => {
    await reset(second);
    const otherApplication = await upload(users.hr, { entityId: second.id });
    const otherPerson = await upload(users.headHr);
    const pending = (await intent(users.hr)).fileId;
    const stale = await upload(users.hr);
    await reset();
    const [cv] = await db.admin<{ id: string }[]>`
      select id from app.file_object where bucket = 'cv' limit 1`;
    for (const fileId of [
      otherApplication,
      otherPerson,
      pending,
      stale,
      randomUUID(),
      ...(cv ? [cv.id] : []),
    ])
      await expect(save(users.hr, { fileId })).rejects.toMatchObject({
        code: 'FILE_NOT_READY',
      });
    expect(await revisions()).toEqual([]);
    expect(await attemptOf()).toMatchObject({ status: 'SCHEDULED' });
  });

  it('refuses a file a revision already uses', async () => {
    const fileId = await upload(users.hr);
    await save(users.hr, { fileId });
    await db.admin`update app.polygraph set status = 'RESULT_RETURNED'
      where application_id = ${app.id}`;
    await expect(
      save(users.hr, { fileId, expectedVersion: 2 }),
    ).rejects.toMatchObject({ code: 'FILE_NOT_READY' });
  });

  it('keeps one revision when two results race', async () => {
    const files = [await upload(users.hr), await upload(users.headHr)];
    const settled = await Promise.allSettled([
      save(users.hr, { fileId: files[0]! }),
      save(users.headHr, { fileId: files[1]!, outcome: 'FAIL' }),
    ]);
    expect(settled.map((item) => item.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(settled.find((item) => item.status === 'rejected')).toMatchObject({
      reason: { code: 'STALE_STATE' },
    });
    expect(await revisions()).toHaveLength(1);
  });

  it('replays by key, refuses a reused key, a stale version and a lost role', async () => {
    const gone = await addUser(db, 'HR', app.verticalId);
    const fileId = await upload(gone);
    const key = randomUUID();
    const first = await save(gone, { fileId }, key);
    expect(await save(gone, { fileId }, key)).toEqual(first);
    await expect(
      save(gone, { fileId, outcome: 'FAIL' }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await expect(save(gone, { fileId }, key, second)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    await expect(save(gone, { fileId })).rejects.toMatchObject({
      code: 'STALE_STATE',
    });
    expect(await revisions()).toHaveLength(1);
    await db.admin`delete from app.user_role where user_id = ${gone.id}`;
    await expect(save(gone, { fileId }, key)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('PDF URL [POLY-04]', () => {
  let resultId: string;
  beforeEach(async () => {
    await save(users.hr, { fileId: await upload(users.hr) });
    resultId = (await revisions())[0]!.id;
  });

  it.each(writers)('gives %s a 60 second audited URL', async (actor) => {
    const at = nextTime();
    const issued = await issuePolygraphFileUrl(
      as(users[actor], at),
      { applicationId: app.id, resultId },
      { disposition: 'attachment' },
      storage,
    );
    expect(issued).toMatchObject({
      disposition: 'attachment',
      expiresAt: new Date(at.getTime() + 60_000).toISOString(),
    });
    expect(storage.issued.at(-1)).toMatchObject({
      ttlSeconds: 60,
      download: 'polygraph-1-1.pdf',
    });
    const [audit] = await db.admin`select actor_id as actor, details,
        before, after from app.audit_log
        where action = 'polygraph.file_url_issued' order by id desc limit 1`;
    expect(audit).toEqual({
      actor: users[actor].id,
      details: { attemptNo: 1, revisionNo: 1 },
      before: null,
      after: null,
    });
  });

  it('opens inline without a download name', async () => {
    await expect(urlFor(users.hr, resultId, 'inline')).resolves.toMatchObject({
      disposition: 'inline',
    });
    expect(storage.issued.at(-1)!.download).toBeUndefined();
  });

  it.each([...forbidden, ...hidden])('answers 404 to %s', async (actor) => {
    await expect(urlFor(users[actor], resultId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(storage.issued).toEqual([]);
  });

  it('is not reachable through another application or the candidate file routes', async () => {
    await reset(second);
    await expect(
      urlFor(users.admin, resultId, 'attachment', second.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(urlFor(users.admin, randomUUID())).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const { fileId } = (await revisions())[0]!;
    await expect(
      issueFileUrl(
        as(users.admin),
        fileId,
        { disposition: 'attachment' },
        storage,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(storage.issued).toEqual([]);
  });

  it('refuses a changed object', async () => {
    const { fileId } = (await revisions())[0]!;
    await put(fileId, new TextEncoder().encode('%PDF-1.7 other content'));
    await expect(urlFor(users.hr, resultId)).rejects.toMatchObject({
      code: 'FILE_CHANGED',
    });
  });

  it('hides the file of a deleted candidate and of a lost vertical', async () => {
    const gone = await addUser(db, 'HR', app.verticalId);
    await expect(urlFor(gone, resultId)).resolves.toBeDefined();
    await db.admin`delete from app.user_role where user_id = ${gone.id}`;
    await expect(
      urlFor({ id: gone.id, roles: [] }, resultId),
    ).rejects.toBeInstanceOf(NotFoundError);
    await db.admin`update app.candidate set deleted_at = now(), deleted_by = owner_id,
      delete_reason = 'тест' where id = ${app.candidateId}`;
    await expect(urlFor(users.admin, resultId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await db.admin`update app.candidate set deleted_at = null, deleted_by = null,
      delete_reason = null where id = ${app.candidateId}`;
  });
});

describe('no trace for other readers [D242, D243]', () => {
  it('keeps outcome, comment, file and revision out of every other read', async () => {
    const fileId = await upload(users.hr);
    await save(users.hr, { fileId, outcome: 'PASS' });
    const { id: resultId } = (await revisions())[0]!;
    const { key } = await fileRow(fileId);
    for (const actor of ['head', 'owner', 'lead', 'headHr'] as const) {
      const ctx = as(users[actor]);
      const [history, ...surfaces] = await Promise.all([
        getCandidateHistory(ctx, app.candidateId, { filter: 'all' }),
        getApplication(ctx, app.id).then(({ polygraphDetails, ...detail }) => ({
          ...detail,
          ...(actor === 'headHr' ? {} : { polygraphDetails }),
        })),
        getCandidateCard(ctx, app.candidateId),
        listApplicationBoard(ctx, {
          verticalId: app.verticalId,
          mine: false,
        }),
        listCalendar(ctx, {
          from: '2026-01-01T00:00:00Z',
          to: '2026-02-01T00:00:00Z',
        }),
        listMyTasks(ctx),
        listVacancyHistoryPage(ctx, app.vacancyId, {}).catch(
          (error: unknown) => {
            expect(error).toBeInstanceOf(Error);
            return null;
          },
        ),
      ]);
      expect(history.items).toContainEqual(
        expect.objectContaining({ type: 'polygraph.result_recorded' }),
      );
      expect(JSON.stringify(surfaces)).not.toContain('result_recorded');
      const text = JSON.stringify([history, ...surfaces]);
      for (const secret of [
        COMMENT,
        fileId,
        resultId,
        key,
        'PENDING_REVIEW',
        '"outcome":"PASS"',
      ])
        expect(text).not.toContain(secret);
    }
  });
});

describe('cleanup of unused conclusions [ADR-028 §8]', () => {
  let day = 0;
  const cleanAt = (from: Date, hours: number) =>
    runFilesCleanup(
      drizzle(db.runtime, { schema }),
      fixedClock(new Date(from.getTime() + hours * HOUR + ++day * 1000)),
      storage,
    );

  it('removes a ready unused file after 24 hours and keeps a used one', async () => {
    await db.admin`delete from app.job_run`;
    const unused = await upload(users.hr);
    const used = await upload(users.hr);
    await save(users.hr, { fileId: used });
    const { createdAt, key } = await fileRow(unused);
    await cleanAt(createdAt, 23);
    expect((await fileRow(unused)).status).toBe('READY');
    await db.admin`delete from app.job_run`;
    await cleanAt(createdAt, 25);
    expect(await fileRow(unused)).toMatchObject({
      status: 'PURGED',
      name: null,
    });
    expect(storage.objects.has(`polygraph/${key}`)).toBe(false);
    expect((await fileRow(used)).status).toBe('READY');
  });

  it('expires an unfinished upload', async () => {
    await db.admin`delete from app.job_run`;
    const { fileId } = await intent(users.hr);
    await put(fileId);
    const { createdAt } = await fileRow(fileId);
    await cleanAt(createdAt, 3);
    expect((await fileRow(fileId)).status).toBe('PURGED');
    await expect(
      completeUpload(as(users.hr), fileId, storage),
    ).rejects.toMatchObject({ code: 'FILE_NOT_PENDING' });
    await expect(save(users.hr, { fileId })).rejects.toMatchObject({
      code: 'FILE_NOT_READY',
    });
  });

  it('skips a file that a save holds locked', async () => {
    await db.admin`delete from app.job_run`;
    const fileId = await upload(users.hr);
    const { createdAt } = await fileRow(fileId);
    await db.admin.begin(async (held) => {
      await held`select id from app.file_object where id = ${fileId} for update`;
      await cleanAt(createdAt, 25);
    });
    expect((await fileRow(fileId)).status).toBe('READY');
  });
});

describe('candidate merge [ADR-028]', () => {
  it('keeps the revision and the file readable on the surviving candidate', async () => {
    await save(users.hr, { fileId: await upload(users.hr) });
    const { id: resultId } = (await revisions())[0]!;
    const winner = randomUUID();
    await db.admin`insert into app.candidate
      (id, vertical_id, full_name, sourcer_id, owner_id, sourcer_since,
        last_activity_at, created_at)
      values (${winner}, ${app.verticalId}, 'Тестовий Обʼєднаний', ${users.owner.id},
        ${users.owner.id}, now(), now(), '2000-01-01T00:00:00Z')`;
    const [versions] = await db.admin<{ loser: number; winner: number }[]>`
      select (select version from app.candidate where id = ${app.candidateId}) as loser,
        (select version from app.candidate where id = ${winner}) as winner`;
    await mergeCandidates(
      as(users.admin),
      app.candidateId,
      {
        intoCandidateId: winner,
        expectedVersion: versions!.loser,
        intoExpectedVersion: versions!.winner,
        reason: 'дубль',
      },
      randomUUID(),
    );
    await expect(urlFor(users.hr, resultId)).resolves.toBeDefined();
    await expect(urlFor(users.owner, resultId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
