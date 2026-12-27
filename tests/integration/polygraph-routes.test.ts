import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as READ } from '../../app/api/v1/applications/[applicationId]/polygraph/route';
import { GET as ASSIGNEES } from '../../app/api/v1/applications/[applicationId]/polygraph/assignees/route';
import { POST as ASSIGN } from '../../app/api/v1/applications/[applicationId]/polygraph/assign/route';
import { POST as NO_SHOW } from '../../app/api/v1/applications/[applicationId]/polygraph/no-show/route';
import { POST as RESULT } from '../../app/api/v1/applications/[applicationId]/polygraph/result/route';
import { POST as REJECT } from '../../app/api/v1/applications/[applicationId]/polygraph/reject/route';
import { POST as RETAKE } from '../../app/api/v1/applications/[applicationId]/polygraph/retake/route';
import { POST as RETURN } from '../../app/api/v1/applications/[applicationId]/polygraph/return/route';
import { POST as REVIEW } from '../../app/api/v1/applications/[applicationId]/polygraph/review/route';
import { GET as FILE_URL } from '../../app/api/v1/applications/[applicationId]/polygraph/results/[resultId]/file-url/route';
import { POST as COMPLETE } from '../../app/api/v1/files/[fileId]/complete/route';
import { POST as INTENT } from '../../app/api/v1/files/upload-intents/route';
import { POST as SCHEDULE } from '../../app/api/v1/applications/[applicationId]/polygraph/schedule/route';
import { applicationSchema } from '../../lib/schemas/application';
import { polygraphAssigneesSchema } from '../../lib/schemas/polygraph';
import {
  polygraphPlanningReadSchema,
  polygraphReadSchema,
} from '../../lib/schemas/polygraph-read';
import * as schema from '../../server/db/schema';
import type * as storageModule from '../../server/integrations/storage';
import { FakeFileStorage } from '../support/file-storage-fake';
import { demoId } from '../../server/db/seed/index';
import { TEST_APP_URL } from '../support/auth-fakes';
import {
  apiRequest as request,
  captureLogs,
  createRouteDatabase,
  signInIdentity,
} from './route-session';

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  identity: null as unknown,
  storage: undefined as unknown,
}));

vi.mock('../../server/integrations/storage', async (original) => ({
  ...(await original<typeof storageModule>()),
  fileStorage: () => holder.storage,
}));

vi.mock('../../server/context/app', () => ({
  appContextDependencies: {
    db: () => holder.db,
    clock: { now: () => new Date('2026-11-16T08:00:00Z') },
    verifyIdentity: async () => holder.identity,
  },
}));

const ADDRESS = 'вул. СЕКРЕТНА-АДРЕСА, 7731';
const NOTE = 'СЕКРЕТНИЙ-КОМЕНТАР-7731';
let db: Awaited<ReturnType<typeof createRouteDatabase>>;
let applicationId: string;
let logs: ReturnType<typeof captureLogs>;

const signIn = async (email: string) => {
  holder.identity = await signInIdentity(db, email);
};
const on = () => ({ params: Promise.resolve({ applicationId }) });
const path = (command: string) =>
  `/applications/${applicationId}/polygraph/${command}`;
const post = (
  handler: typeof ASSIGN,
  command: string,
  body: unknown,
  key: string = randomUUID(),
) => handler(request('POST', path(command), body, key), on());

beforeAll(async () => {
  process.env.APP_URL = TEST_APP_URL;
  db = await createRouteDatabase();
  holder.db = drizzle(db.runtime, { schema });
  const [app] = await db.admin<{ id: string }[]>`
    select a.id from app.application a join app.polygraph p on p.application_id = a.id
    join app.vacancy v on v.id = a.vacancy_id join app.vertical t on t.id = a.vertical_id
    where a.stage = 'POLYGRAPH' and v.status = 'OPEN' and t.name = 'Гемблінг'
    order by a.id limit 1`;
  applicationId = app!.id;
  logs = captureLogs();
}, 300_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await db.drop();
});

describe('polygraph routes [POLY-01, POLY-02, ADR-028 §10]', () => {
  it('returns only the role-scoped polygraph projection [POLY-05, D258]', async () => {
    const read = () =>
      READ(request('GET', `/applications/${applicationId}/polygraph`), on());
    holder.identity = null;
    expect((await read()).status).toBe(401);

    await signIn('finance@demo');
    expect((await read()).status).toBe(404);

    await signIn('head.recruiter.gambling@demo');
    const ordinary = await read();
    expect(ordinary.status).toBe(200);
    expect(polygraphReadSchema.parse(await ordinary.json())).toEqual({
      latest: {
        state: 'UNASSIGNED',
        scheduledAt: null,
        hrName: null,
        city: null,
        address: null,
        directions: null,
      },
      actions: [],
    });

    await signIn('head.hr@demo');
    const restricted = await read();
    expect(restricted.status).toBe(200);
    const body = polygraphReadSchema.parse(await restricted.json());
    expect(body.attempts).toEqual([body.latest]);
    expect(body.latest).toMatchObject({
      status: 'UNASSIGNED',
      attemptNo: 1,
      revisions: [],
    });
  });

  it('serves assignees, assign, schedule and no-show with the documented errors', async () => {
    const hrUserId = demoId('user:hr@demo');
    const assign = { expectedVersion: 1, hrUserId };
    holder.identity = null;
    expect((await post(ASSIGN, 'assign', assign)).status).toBe(401);

    await signIn('hr@demo');
    expect(
      (await ASSIGNEES(request('GET', path('assignees')), on())).status,
    ).toBe(403);
    const key = randomUUID();
    const assigned = await post(ASSIGN, 'assign', assign, key);
    expect(assigned.status).toBe(200);
    const stored = applicationSchema.parse(await assigned.json());
    const replay = await post(ASSIGN, 'assign', assign, key);
    expect(await replay.json()).toEqual(stored);

    const session = {
      expectedVersion: 2,
      city: 'Демо-місто',
      address: ADDRESS,
      scheduledAt: '2090-01-14T11:00:00+02:00',
    };
    const invalid = await post(SCHEDULE, 'schedule', {
      ...session,
      scheduledAt: '2090-01-14T11:00:00',
    });
    expect(invalid.status).toBe(400);
    const problem = await invalid.text();
    expect(problem).not.toContain(ADDRESS);
    expect(JSON.parse(problem)).toMatchObject({
      errors: [{ path: 'body.scheduledAt', code: 'invalid_format' }],
    });
    const stale = await post(SCHEDULE, 'schedule', {
      ...session,
      expectedVersion: 1,
    });
    expect(await stale.json()).toMatchObject({ code: 'STALE_STATE' });
    const scheduled = await post(SCHEDULE, 'schedule', session);
    expect(scheduled.status).toBe(200);
    expect(await scheduled.text()).not.toContain(ADDRESS);
    const read = (query = '') =>
      READ(
        request('GET', `/applications/${applicationId}/polygraph${query}`),
        on(),
      );
    const legacy = await read();
    expect(polygraphReadSchema.safeParse(await legacy.json()).success).toBe(
      true,
    );
    expect(
      polygraphReadSchema.safeParse(
        await (await read('?includePlanning=false')).json(),
      ).success,
    ).toBe(true);
    const planning = await read('?includePlanning=true');
    expect(planning.status).toBe(200);
    expect(
      polygraphPlanningReadSchema.parse(await planning.json()),
    ).toMatchObject({
      schedule: { locationId: null, city: session.city, address: ADDRESS },
      message: { kind: 'INVITATION', address: ADDRESS },
      cancellation: { scheduledAt: '2090-01-14T09:00:00.000Z' },
    });
    expect((await read('?includePlanning=invalid')).status).toBe(400);

    const [subject] = await db.admin<{ vacancyId: string; lead: string }[]>`
      select a.vacancy_id as "vacancyId", u.email as lead
      from app.application a join app.app_user u on u.id = a.team_lead_id
      where a.id = ${applicationId}`;
    await signIn(subject!.lead);
    const lead = polygraphPlanningReadSchema.parse(
      await (await read('?includePlanning=true')).json(),
    );
    expect(lead).not.toHaveProperty('cancellation');
    expect(lead).not.toHaveProperty('message');
    await db.admin`update app.vacancy set status = 'CANCELLED', closed_at = now(), cancelled_at = now()
      where id = ${subject!.vacancyId}`;
    await signIn('hr@demo');
    const cancelled = polygraphPlanningReadSchema.parse(
      await (await read('?includePlanning=true')).json(),
    );
    expect(cancelled).not.toHaveProperty('message');
    expect(cancelled.cancellation).toEqual({
      scheduledAt: '2090-01-14T09:00:00.000Z',
    });
    await db.admin`alter table app.vacancy disable trigger user`;
    await db.admin`update app.vacancy set status = 'OPEN', closed_at = null, cancelled_at = null
      where id = ${subject!.vacancyId}`;
    await db.admin`alter table app.vacancy enable trigger user`;

    const early = await post(NO_SHOW, 'no-show', {
      expectedVersion: 3,
      comment: NOTE,
    });
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ code: 'POLYGRAPH_NOT_STARTED' });

    await signIn('head.hr@demo');
    const listed = await ASSIGNEES(request('GET', path('assignees')), on());
    expect(listed.status).toBe(200);
    expect(
      polygraphAssigneesSchema.parse(await listed.json()).items.length,
    ).toBeGreaterThan(0);

    await signIn('finance@demo');
    expect((await post(ASSIGN, 'assign', assign)).status).toBe(404);
    await signIn('head.recruiter.gambling@demo');
    expect((await post(ASSIGN, 'assign', assign)).status).toBe(403);

    const written = logs.text();
    expect(written).not.toContain(ADDRESS);
    expect(written).not.toContain(NOTE);
  });

  it('uploads, records and reads one conclusion [POLY-03, POLY-04]', async () => {
    const storage = new FakeFileStorage();
    holder.storage = storage;
    await db.admin`update app.polygraph set scheduled_at = '2026-11-15T09:00:00Z'
      where application_id = ${applicationId}`;
    const bytes = new TextEncoder().encode('%PDF-1.7 conclusion');
    const intentBody = {
      purpose: 'polygraph',
      entityType: 'application',
      entityId: applicationId,
      filename: 'a.pdf',
      size: bytes.length,
      mime: 'application/pdf',
    };
    const intent = () =>
      INTENT(request('POST', '/files/upload-intents', intentBody), {
        params: Promise.resolve({}),
      });

    await signIn('head.recruiter.gambling@demo');
    expect((await intent()).status).toBe(403);
    await signIn('finance@demo');
    expect((await intent()).status).toBe(404);
    await signIn('hr@demo');
    const issued = await intent();
    expect(issued.status).toBe(201);
    const { fileId } = (await issued.json()) as { fileId: string };
    const [file] = await db.admin<{ key: string }[]>`
      select storage_key as key from app.file_object where id = ${fileId}`;
    storage.put('polygraph', file!.key, bytes);
    const completed = await COMPLETE(
      request('POST', `/files/${fileId}/complete`, {}),
      { params: Promise.resolve({ fileId }) },
    );
    expect(await completed.json()).toEqual({ fileId, kind: 'POLYGRAPH' });

    const [current] = await db.admin<{ version: number }[]>`
      select version from app.application where id = ${applicationId}`;
    const result = {
      expectedVersion: current!.version,
      outcome: 'FAIL',
      comment: NOTE,
    };
    const missing = await post(RESULT, 'result', result);
    expect(await missing.json()).toMatchObject({
      errors: [{ path: 'body.fileId', code: 'FILE_REQUIRED' }],
    });
    const saved = await post(RESULT, 'result', { ...result, fileId });
    expect(saved.status).toBe(200);
    expect(await saved.text()).not.toContain(NOTE);

    const [row] = await db.admin<{ id: string }[]>`
      select id from app.polygraph_result where file_id = ${fileId}`;
    const url = (resultId: string) =>
      FILE_URL(
        request(
          'GET',
          `/applications/${applicationId}/polygraph/results/${resultId}/file-url?disposition=inline`,
        ),
        { params: Promise.resolve({ applicationId, resultId }) },
      );
    holder.identity = null;
    expect((await url(row!.id)).status).toBe(401);
    for (const email of [
      'finance@demo',
      'head.recruiter.gambling@demo',
      'recruiter1.gambling@demo',
      'vasyl.tl@demo',
    ]) {
      await signIn(email);
      expect((await url(row!.id)).status).toBe(404);
    }
    await signIn('head.hr@demo');
    expect((await url(randomUUID())).status).toBe(404);
    const read = await url(row!.id);
    expect(read.status).toBe(200);
    expect(read.headers.get('cache-control')).toBe('private, no-store');
    expect(await read.json()).toMatchObject({ disposition: 'inline' });

    const written = logs.text();
    for (const secret of [NOTE, file!.key, 'read-secret', 'upload-secret'])
      expect(written).not.toContain(secret);
  });

  it('serves review, retake and reject with the documented errors [POLY-05]', async () => {
    const version = async () =>
      (
        await db.admin<{ version: number }[]>`
          select version from app.application where id = ${applicationId}`
      )[0]!.version;
    const review = {
      expectedVersion: await version(),
      decision: 'CONFIRM',
      comment: NOTE,
    };
    holder.identity = null;
    expect((await post(REVIEW, 'review', review)).status).toBe(401);
    for (const [email, status] of [
      ['finance@demo', 404],
      ['hr@demo', 403],
      ['head.recruiter.gambling@demo', 403],
    ] as const) {
      await signIn(email);
      expect((await post(REVIEW, 'review', review)).status).toBe(status);
      expect((await post(RETAKE, 'retake', {})).status).toBe(status);
      expect((await post(REJECT, 'reject', {})).status).toBe(status);
      expect((await post(RETURN, 'return', {})).status).toBe(status);
    }

    await signIn('head.hr@demo');
    const empty = await post(RETURN, 'return', {
      expectedVersion: review.expectedVersion,
      comment: ' ',
    });
    expect(await empty.json()).toMatchObject({
      errors: [{ path: 'body.comment' }],
    });
    const sentBack = await post(RETURN, 'return', {
      expectedVersion: review.expectedVersion,
      comment: NOTE,
    });
    expect(sentBack.status).toBe(200);
    expect(await sentBack.text()).not.toContain(NOTE);
    await signIn('hr@demo');
    const corrected = await post(RESULT, 'result', {
      expectedVersion: await version(),
      outcome: 'FAIL',
      comment: NOTE,
    });
    expect(corrected.status).toBe(200);
    expect(await corrected.text()).not.toContain(NOTE);
    review.expectedVersion = await version();
    await signIn('head.hr@demo');
    const missing = await post(REVIEW, 'review', {
      expectedVersion: review.expectedVersion,
      decision: 'NOT_CONFIRM',
    });
    expect(await missing.json()).toMatchObject({
      errors: [{ path: 'body.comment', code: 'invalid_type' }],
    });
    const key = randomUUID();
    const reviewed = await post(REVIEW, 'review', review, key);
    expect(reviewed.status).toBe(200);
    const text = await reviewed.text();
    expect(text).not.toContain(NOTE);
    expect(applicationSchema.parse(JSON.parse(text)).stage).toBe('POLYGRAPH');
    expect(await (await post(REVIEW, 'review', review, key)).text()).toBe(text);

    const retaken = await post(RETAKE, 'retake', {
      expectedVersion: await version(),
      hrUserId: demoId('user:hr@demo'),
      comment: NOTE,
    });
    expect(retaken.status).toBe(200);
    expect(await retaken.text()).not.toContain(NOTE);

    const rejection = {
      expectedVersion: await version(),
      reasonCode: 'POLYGRAPH_FAILED',
      comment: NOTE,
    };
    const open = await post(REJECT, 'reject', rejection);
    expect(await open.json()).toMatchObject({ code: 'INVALID_TRANSITION' });
    await db.admin`update app.polygraph set status = 'NOT_CONFIRMED',
      scheduled_at = now() where application_id = ${applicationId}
      and status = 'ASSIGNED'`;
    const rejected = await post(REJECT, 'reject', rejection);
    expect(rejected.status).toBe(200);
    expect(applicationSchema.parse(await rejected.json()).stage).toBe(
      'REJECTED',
    );
    expect(logs.text()).not.toContain(NOTE);
  });
});
