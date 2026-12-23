import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import { createDatabase } from '../../server/db';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { logger } from '../../server/observability/logger';
import { enqueueCandidateLetter } from '../../server/services/notification/enqueue';
import { createTemporaryDatabase } from './temporary-database';

const holder = vi.hoisted(() => ({
  ctx: null as unknown,
  sendAfter: null as unknown,
}));
vi.mock('@/server/context/app', () => ({
  appContextDependencies: { db: () => null, clock: null },
}));
vi.mock('../../server/context/request-context', async (original) => ({
  ...(await original()),
  resolveRequestContext: async () => holder.ctx,
}));
vi.mock('@/server/jobs/send-after', () => ({
  sendAfterResponse: (ids: readonly string[]) =>
    (holder.sendAfter as (ids: readonly string[]) => void)(ids),
}));

import { GET as getCancellation } from '../../app/api/v1/applications/[applicationId]/cancellation-text/route';
import { POST as postMark } from '../../app/api/v1/applications/[applicationId]/candidate-emails/[deliveryId]/mark-sent/route';
import { POST as postResend } from '../../app/api/v1/applications/[applicationId]/candidate-emails/[deliveryId]/resend/route';
import { GET as getText } from '../../app/api/v1/applications/[applicationId]/candidate-emails/[deliveryId]/text/route';
import { GET as getList } from '../../app/api/v1/applications/[applicationId]/candidate-emails/route';

const APP_URL = 'http://app.fixture.test';
const NOW = new Date('2027-01-11T09:00:00Z');
const START = new Date('2027-01-14T09:00:00Z');
const MEET = 'https://meet.google.com/abc-defg-hij';
const EMAIL = 'letter.probe@fixture.test';
const NAME = 'Проба Листова';
const OWNER = 'recruiter1.gambling@demo';
const SOURCER = 'recruiter2.gambling@demo';
const LEAD = 'vasyl.tl@demo';

const idOf = (email: string) => demoId(`user:${email}`);
let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let database: ReturnType<typeof createDatabase>;
let applicationId: string;
let candidateId: string;
let vacancyId: string;
let interviewId: string;
let now = NOW;
const clock = { now: () => now };
const sendAfter = vi.fn<(ids: readonly string[]) => void>();

beforeAll(async () => {
  vi.stubEnv('APP_URL', APP_URL);
  temporary = await createTemporaryDatabase();
  await seedDemo(temporary.source);
  await seedDemoVacancies(temporary.source);
  await seedDemoCandidates(temporary.source);
  database = createDatabase(temporary.source.DATABASE_URL);
  holder.sendAfter = sendAfter;
  const [row] = await temporary.admin`
    select a.id, a.candidate_id, a.vacancy_id from app.application a
    join app.candidate c on c.id = a.candidate_id and c.vertical_id = a.vertical_id
    join app.vacancy v on v.id = a.vacancy_id and v.status = 'OPEN'
    where a.vertical_id = ${DEMO_VERTICALS.gambling} and a.stage = 'SUBMITTED_TO_TL'
      and a.deleted_at is null order by a.id limit 1`;
  applicationId = row!.id as string;
  candidateId = row!.candidate_id as string;
  vacancyId = row!.vacancy_id as string;
}, 180_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await database.close();
  await temporary.drop();
});

beforeEach(async () => {
  now = NOW;
  sendAfter.mockClear();
  vi.stubEnv('APP_URL', APP_URL);
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('MAILPIT_URL', 'http://127.0.0.1:1');
  vi.stubEnv('COMPANY_NAME', 'Фікстура');
  vi.stubEnv('CANDIDATE_EMAIL_FROM', 'jobs@fixture.test');
  await reset();
  as(OWNER);
});

async function reset() {
  const { admin } = temporary;
  await admin`delete from app.rate_limit_bucket`;
  await admin`delete from app.notification_delivery`;
  await admin`delete from app.interview where application_id = ${applicationId}`;
  await admin`update app.candidate set email = ${EMAIL}, email_normalized = ${EMAIL},
    full_name = ${NAME}, consent_given_on = '2026-11-01' where id = ${candidateId}`;
  await admin`update app.vacancy set status = 'OPEN' where id = ${vacancyId}`;
  await admin`update app.application set stage = 'TL_INTERVIEW', max_stage_reached = 4,
    tl_decision = 'ACCEPTED', owner_id = ${idOf(OWNER)}, sourcer_id = ${idOf(SOURCER)},
    team_lead_id = ${idOf(LEAD)} where id = ${applicationId}`;
  interviewId = randomUUID();
  await admin`insert into app.interview
    (id, application_id, kind, status, meet_url, scheduled_at, interviewer_id, created_by)
    values (${interviewId}, ${applicationId}, 'TL_INTERVIEW', 'SCHEDULED', ${MEET}, ${START},
      ${idOf(LEAD)}, ${idOf(OWNER)})`;
}

function as(email: string) {
  holder.ctx = {
    auth: buildAuthContext({
      userId: idOf(email) as UserId,
      roles: DEMO_USERS.find((user) => user.email === email)!.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    identity: {},
    db: database.db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  } as unknown as RequestContext;
}

const rows = async () =>
  (
    await temporary.admin`select id, type, status, manual_sent_on::text as manual_sent_on,
      manual_by from app.notification_delivery order by created_at, type`
  ).map((row) => ({ ...row }));
const letters = async () =>
  (await rows()).filter((row) => !String(row.type).startsWith('TL_REMINDER'));

async function letter(
  status = 'FAILED',
  values: { error?: string; type?: 'TL_INVITE' | 'TL_CHANGED' } = {},
) {
  await database.db.transaction((tx) =>
    enqueueCandidateLetter(
      tx,
      { clock },
      { interviewId, type: values.type ?? 'TL_INVITE' },
    ),
  );
  const id = (await letters()).at(-1)!.id as string;
  await setStatus(id, status, values.error ?? null);
  return id;
}

async function setStatus(
  id: string,
  status: string,
  error: string | null = null,
) {
  const due = status === 'PENDING' || status === 'RETRY' ? now : null;
  const manual = status === 'SENT_MANUALLY';
  await temporary.admin`update app.notification_delivery set status = ${status},
    next_attempt_at = ${due}, last_error_code = ${error},
    manual_sent_on = ${manual ? '2027-01-11' : null},
    manual_by = ${manual ? idOf(OWNER) : null} where id = ${id}`;
}

const version = async () =>
  (
    await temporary.admin`select version from app.application where id = ${applicationId}`
  )[0]!.version as number;

const context = (deliveryId?: string) => ({
  params: Promise.resolve({
    applicationId,
    ...(deliveryId ? { deliveryId } : {}),
  }),
});
const url = (path: string) =>
  `${APP_URL}/api/v1/applications/${applicationId}/${path}`;
const list = () => getList(new Request(url('candidate-emails')), context());
const text = (id: string) =>
  getText(new Request(url(`candidate-emails/${id}/text`)), context(id));
const cancellation = () =>
  getCancellation(new Request(url('cancellation-text')), context());
const post = (
  handler: typeof postMark,
  id: string,
  body: object,
  key: string = randomUUID(),
) =>
  handler(
    new Request(url(`candidate-emails/${id}`), {
      method: 'POST',
      headers: {
        origin: APP_URL,
        'content-type': 'application/json',
        'x-csrf-protection': '1',
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
    }),
    context(id),
  );
const resend = async (id: string, key?: string) =>
  post(postResend, id, { expectedVersion: await version() }, key);
const mark = async (id: string, sentOn = '2027-01-11', key?: string) =>
  post(postMark, id, { expectedVersion: await version(), sentOn }, key);

const item = async (id: string) =>
  (
    (await (await list()).json()) as { items: Record<string, unknown>[] }
  ).items.find((entry) => entry.id === id)!;
const events = async () =>
  temporary.admin`select type from app.entity_event
    where application_id = ${applicationId} and type = 'candidate_email.sent_manually'`;
const audits = async (action: string) =>
  temporary.admin`select 1 from app.audit_log
    where candidate_id = ${candidateId} and action = ${action}`;
const code = async (response: Response) =>
  ((await response.json()) as { code: string }).code;

describe('who may read and write candidate letters [PIPE-05, D200]', () => {
  const all = (status: number) => [status, status, status, status, status];
  it.each([
    ['admin@demo', all(200)],
    ['head.recruiter.gambling@demo', all(200)],
    [OWNER, all(200)],
    [SOURCER, [200, 403, 403, 403, 403]],
    [LEAD, all(403)],
    ['taras.tl@demo', all(403)],
    ['head.hr@demo', all(403)],
    ['hr@demo', all(403)],
    ['recruiter.crypto@demo', all(404)],
    ['finance@demo', all(404)],
  ])('%s: list, text, cancellation, mark, resend', async (email, expected) => {
    const first = await letter();
    const before = (await events()).length;
    as(email);
    const statuses = [
      (await list()).status,
      (await text(first)).status,
      (await cancellation()).status,
      (await mark(first)).status,
    ];
    await setStatus(first, 'FAILED');
    statuses.push((await resend(first)).status);
    expect(statuses).toEqual(expected);
    if (expected[3] !== 200) {
      expect(await letters()).toHaveLength(1);
      expect((await events()).length).toBe(before);
    }
  });

  it('gives the sourcer the state without actions', async () => {
    const id = await letter();
    as(SOURCER);
    expect(await item(id)).toMatchObject({
      state: 'FAILED',
      canResend: false,
      canMarkSent: false,
      markSentFrom: null,
    });
  });
});

describe('letter states', () => {
  it.each([
    ['PENDING', null, 'QUEUED'],
    ['RETRY', 'TIMEOUT', 'QUEUED'],
    ['SENT', null, 'SENT'],
    ['FAILED', 'REJECTED', 'FAILED'],
    ['FAILED', 'TIMEOUT', 'UNCERTAIN'],
    ['FAILED', 'KEY_REUSED', 'UNCERTAIN'],
    ['CANCELLED', 'IN_FLIGHT', 'UNCERTAIN'],
    ['CANCELLED', null, 'CANCELLED'],
  ])('%s with %s is %s', async (status, error, state) => {
    const id = await letter(status, { error: error ?? undefined });
    expect(await item(id)).toMatchObject({ state });
  });
});

describe('resend', () => {
  it.each(['FAILED', 'SKIPPED', 'MANUAL_REQUIRED'])(
    'queues a new letter after %s and sends it after the response',
    async (status) => {
      const id = await letter(status);
      expect(await item(id)).toMatchObject({ canResend: true });
      const response = await resend(id);
      expect(response.status).toBe(200);
      const [, next] = await letters();
      expect(next).toMatchObject({ type: 'TL_INVITE', status: 'PENDING' });
      expect(sendAfter).toHaveBeenCalledWith([next!.id]);
      expect(
        await audits('application.candidate_email_resent'),
      ).not.toHaveLength(0);
    },
  );

  it.each([
    'PENDING',
    'RETRY',
    'SENT',
    'DELIVERED',
    'SENT_MANUALLY',
    'CANCELLED',
    'BOUNCED',
  ])('refuses a %s letter', async (status) => {
    const id = await letter(status);
    const response = await resend(id);
    expect(response.status).toBe(409);
    expect(await code(response)).toBe('STALE_STATE');
    expect(await letters()).toHaveLength(1);
    expect(sendAfter).not.toHaveBeenCalled();
  });

  it('gives one letter for two clicks and replays the same key', async () => {
    const id = await letter();
    const clicks = await Promise.all([resend(id), resend(id)]);
    expect(clicks.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    expect(await letters()).toHaveLength(2);

    const next = (await letters())[1]!.id as string;
    now = new Date(NOW.getTime() + 1000);
    await setStatus(next, 'FAILED');
    const key = randomUUID();
    expect((await resend(next, key)).status).toBe(200);
    expect((await resend(next, key)).status).toBe(200);
    expect(await letters()).toHaveLength(3);
  });

  it('waits while another letter of the same revision is still queued', async () => {
    const id = await letter();
    now = new Date(NOW.getTime() + 1000);
    expect((await resend(id)).status).toBe(200);
    const next = (await letters())[1]!.id as string;
    await setStatus(next, 'FAILED');
    await setStatus(id, 'RETRY');
    expect(await item(next)).toMatchObject({ canResend: false });
    expect((await resend(next)).status).toBe(409);
    expect(await letters()).toHaveLength(2);
  });

  it('works only on the latest letter', async () => {
    const id = await letter();
    now = new Date(NOW.getTime() + 1000);
    expect((await resend(id)).status).toBe(200);
    await setStatus((await letters())[1]!.id as string, 'FAILED');
    expect((await resend(id)).status).toBe(409);
    expect((await mark(id)).status).toBe(409);
    expect((await text(id)).status).toBe(409);
    expect(await item(id)).toMatchObject({
      canResend: false,
      canMarkSent: false,
    });
    expect(await letters()).toHaveLength(2);
  });

  it('sends an invitation when the candidate never got a letter', async () => {
    const id = await letter('FAILED', { type: 'TL_CHANGED' });
    expect((await resend(id)).status).toBe(200);
    expect((await letters())[1]!.type).toBe('TL_INVITE');
  });

  it.each([
    [
      'NO_CONSENT',
      'LETTER_NOT_SENDABLE',
      () =>
        temporary.admin`update app.candidate set consent_given_on = null where id = ${candidateId}`,
    ],
    [
      'VACANCY_ON_HOLD',
      'VACANCY_ON_HOLD',
      () =>
        temporary.admin`update app.vacancy set status = 'ON_HOLD' where id = ${vacancyId}`,
    ],
    [
      'NOT_CONFIGURED',
      'LETTER_NOT_SENDABLE',
      async () => vi.stubEnv('CANDIDATE_EMAIL_FROM', ''),
    ],
  ])('is blocked with %s', async (reason, problem, block) => {
    const id = await letter();
    await block();
    expect(await item(id)).toMatchObject({
      canResend: false,
      resendBlockedBy: reason,
    });
    const response = await resend(id);
    expect(response.status).toBe(409);
    expect(await code(response)).toBe(problem);
    expect(await letters()).toHaveLength(1);
  });

  it('refuses a stale version and a passed start', async () => {
    const id = await letter();
    const stale = await post(postResend, id, {
      expectedVersion: (await version()) + 1,
    });
    expect(stale.status).toBe(409);
    now = START;
    expect((await resend(id)).status).toBe(409);
    expect(await letters()).toHaveLength(1);
  });
});

describe('manual mark', () => {
  it.each(['MANUAL_REQUIRED', 'FAILED'])(
    'marks a %s letter once, with one history row',
    async (status) => {
      const before = (await events()).length;
      const id = await letter(status);
      const key = randomUUID();
      expect((await mark(id, '2027-01-11', key)).status).toBe(200);
      expect((await mark(id, '2027-01-11', key)).status).toBe(200);
      expect((await mark(id)).status).toBe(409);
      expect((await letters())[0]).toMatchObject({
        status: 'SENT_MANUALLY',
        manual_sent_on: '2027-01-11',
        manual_by: idOf(OWNER),
      });
      expect((await events()).length - before).toBe(1);
      expect(await item(id)).toMatchObject({
        state: 'SENT_MANUALLY',
        manualBy: { id: idOf(OWNER) },
        canMarkSent: false,
      });
    },
  );

  it('counts two parallel marks once', async () => {
    const id = await letter('MANUAL_REQUIRED');
    const before = (await events()).length;
    const results = await Promise.all([mark(id), mark(id)]);
    expect(results.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    expect((await events()).length - before).toBe(1);
  });

  it.each(['PENDING', 'RETRY', 'SENT', 'SKIPPED', 'CANCELLED', 'BOUNCED'])(
    'refuses a %s letter',
    async (status) => {
      const id = await letter(status);
      expect((await mark(id)).status).toBe(409);
      expect((await letters())[0]!.status).toBe(status);
    },
  );

  it('takes a date from the day of the letter to today in Kyiv', async () => {
    const id = await letter('MANUAL_REQUIRED');
    now = new Date('2027-01-12T22:30:00Z');
    expect((await mark(id, '2027-01-10')).status).toBe(400);
    expect((await mark(id, '2027-01-14')).status).toBe(400);
    expect((await mark(id, '2027-01-13')).status).toBe(200);
  });
});

describe('ready texts', () => {
  it('returns name, time and link uncached and writes none of them anywhere', async () => {
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(logger, level),
    );
    const id = await letter('MANUAL_REQUIRED');
    const response = await text(id);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const ready = (await response.json()) as { subject: string; body: string };
    expect(ready.subject).toBe('Запрошення на співбесіду · Фікстура');
    for (const part of [NAME, MEET, '11:00'])
      expect(ready.body).toContain(part);
    await mark(id);
    const written = JSON.stringify([
      spies.flatMap((spy) => spy.mock.calls),
      await temporary.admin`select payload from app.entity_event
        where application_id = ${applicationId}`,
      await temporary.admin`select before, after, details from app.audit_log
        where candidate_id = ${candidateId} and action like 'application.candidate_email%'`,
    ]);
    for (const secret of [NAME, MEET, EMAIL])
      expect(written).not.toContain(secret);
    spies.forEach((spy) => spy.mockRestore());
  });

  it('gives the cancellation text only while the cancelled time is ahead', async () => {
    const read = async () =>
      ((await (await cancellation()).json()) as { text: string | null }).text;
    expect(await read()).toBeNull();
    await temporary.admin`update app.interview set status = 'CANCELLED',
      cancelled_at = ${NOW} where id = ${interviewId}`;
    expect(await read()).toContain(`${NAME}!`);
    now = START;
    expect(await read()).toBeNull();
  });
});
