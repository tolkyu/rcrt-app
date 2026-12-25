import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as ASSIGNEES } from '../../app/api/v1/applications/[applicationId]/polygraph/assignees/route';
import { POST as ASSIGN } from '../../app/api/v1/applications/[applicationId]/polygraph/assign/route';
import { POST as NO_SHOW } from '../../app/api/v1/applications/[applicationId]/polygraph/no-show/route';
import { POST as SCHEDULE } from '../../app/api/v1/applications/[applicationId]/polygraph/schedule/route';
import { applicationSchema } from '../../lib/schemas/application';
import { polygraphAssigneesSchema } from '../../lib/schemas/polygraph';
import * as schema from '../../server/db/schema';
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
});
