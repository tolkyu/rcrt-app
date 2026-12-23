import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { application } from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { runNotificationsDispatch } from '../../server/jobs/notifications-dispatch';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { createDatabase, type DbExecutor } from '../../server/db';
import type {
  EmailMessage,
  SendErrorCode,
  SendResult,
} from '../../server/integrations/email/transport';
import { logger } from '../../server/observability/logger';
import {
  cancelDeliveries,
  findLastReceivedLetter,
} from '../../server/repositories/notification-delivery';
import { dispatchDueDeliveries } from '../../server/services/notification/dispatch';
import { enqueueCandidateLetter } from '../../server/services/notification/enqueue';
import { createTemporaryDatabase } from './temporary-database';

const NOW = new Date('2027-01-11T09:00:00Z');
const START = new Date('2027-01-14T09:00:00Z');
const MINUTE = 60_000;
const MEET = 'https://meet.google.com/abc-defg-hij';
const EMAIL = 'letter.probe@fixture.test';
const NAME = 'Проба Листова';
const env = {
  APP_ENV: 'local',
  MAILPIT_URL: 'http://127.0.0.1:1',
  COMPANY_NAME: 'Фікстура',
  CANDIDATE_EMAIL_FROM: 'jobs@fixture.test',
};

let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let database: ReturnType<typeof createDatabase>;
let applicationId: string;
let candidateId: string;
let vacancyId: string;
let ownerId: string;
let now = NOW;
const clock = { now: () => now };

beforeAll(async () => {
  temporary = await createTemporaryDatabase();
  await seedDemo(temporary.source);
  await seedDemoVacancies(temporary.source);
  await seedDemoCandidates(temporary.source);
  database = createDatabase(temporary.source.DATABASE_URL);
  const [row] = await temporary.admin`
    select a.id, a.candidate_id, a.vacancy_id, a.owner_id
    from app.application a join app.vacancy v on v.id = a.vacancy_id
    where a.stage = 'NEW' and v.status = 'OPEN' order by a.id limit 1`;
  applicationId = row!.id as string;
  candidateId = row!.candidate_id as string;
  vacancyId = row!.vacancy_id as string;
  ownerId = row!.owner_id as string;
}, 180_000);
afterAll(async () => {
  await database.close();
  await temporary.drop();
});

async function reset() {
  now = NOW;
  const { admin } = temporary;
  await admin`delete from app.notification_delivery`;
  await admin`update app.candidate set email = ${EMAIL}, email_normalized = ${EMAIL},
    full_name = ${NAME}, consent_given_on = '2026-11-01', deleted_at = null,
    deleted_by = null, delete_reason = null where id = ${candidateId}`;
  await admin`update app.application set deleted_at = null, deleted_by = null, delete_reason = null
    where id = ${applicationId}`;
  await admin`update app.vacancy set status = 'OPEN' where id = ${vacancyId}`;
  await admin`update app.app_user set is_active = true, deactivated_at = null,
    deactivated_by = null where id = ${ownerId}`;
}

async function interview(kind = 'TL_INTERVIEW') {
  await reset();
  const id = randomUUID();
  await temporary.admin`delete from app.interview where application_id = ${applicationId}`;
  await temporary.admin`insert into app.interview
    (id, application_id, kind, status, meet_url, scheduled_at, interviewer_id, created_by)
    values (${id}, ${applicationId}, ${kind}, 'SCHEDULED', ${MEET}, ${START}, ${ownerId}, ${ownerId})`;
  return id;
}

const enqueue = (
  interviewId: string,
  type: 'TL_INVITE' | 'TL_CHANGED' | 'SCREENING_INVITE' = 'TL_INVITE',
  environment: Record<string, string | undefined> = env,
  resend?: number,
) =>
  database.db.transaction((tx) =>
    enqueueCandidateLetter(
      tx,
      { clock },
      { interviewId, type, resend },
      environment,
    ),
  );

const rows = async () =>
  (
    await temporary.admin`select id, type, status, reason_code, attempts,
      last_error_code, next_attempt_at, params, sent_at, revision
      from app.notification_delivery order by type, dedupe_key`
  ).map((row) => ({ ...row }));
const invite = async () => (await rows()).find((r) => r.type === 'TL_INVITE')!;

const accepted: SendResult = { ok: true, providerMessageId: null };
const refused = (errorCode: SendErrorCode): SendResult => ({
  ok: false,
  errorCode,
  retryable: errorCode !== 'REJECTED' && errorCode !== 'KEY_REUSED',
});
const sender = (result: SendResult = accepted) =>
  vi.fn<(message: EmailMessage) => Promise<SendResult>>(async () => result);

const dispatch = (
  send: (message: EmailMessage) => Promise<SendResult>,
  environment: Record<string, string | undefined> = env,
  db: DbExecutor = database.db,
) =>
  dispatchDueDeliveries({
    db,
    clock,
    requestId: randomUUID(),
    env: environment,
    send,
  });

const pause = (ms: number) =>
  new Promise<'pause'>((resolve) => setTimeout(() => resolve('pause'), ms));
function gate<T = void>() {
  let open!: (value: T) => void;
  const opened = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}
async function blockedBackend() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [row] = await temporary.admin`select count(*)::int as waiting
      from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`;
    if ((row!.waiting as number) > 0) return;
    await pause(10);
  }
  throw new Error('no backend is waiting');
}

const events = async () =>
  (
    await temporary.admin`select type, payload from app.entity_event
      where application_id = ${applicationId} and type like 'candidate_email.%'
      order by id`
  ).map((row) => row.type as string);
let seen = 0;
const newEvents = async () => {
  const all = await events();
  const added = all.slice(seen);
  seen = all.length;
  return added;
};

describe('enqueue [PIPE-05, D200]', () => {
  it('writes the invite and both reminders once, without personal data', async () => {
    const id = await interview();
    const first = await enqueue(id);
    expect(first).toHaveLength(1);
    expect(await enqueue(id)).toEqual([]);
    const all = await rows();
    expect(
      all.map((r) => [r.type, r.status, r.next_attempt_at, r.params]),
    ).toEqual([
      ['TL_INVITE', 'PENDING', NOW, { startsAt: START.toISOString() }],
      [
        'TL_REMINDER_1H',
        'PENDING',
        new Date(START.getTime() - 60 * MINUTE),
        { startsAt: START.toISOString() },
      ],
      [
        'TL_REMINDER_24H',
        'PENDING',
        new Date(START.getTime() - 24 * 60 * MINUTE),
        { startsAt: START.toISOString() },
      ],
    ]);
    const stored = JSON.stringify(
      await temporary.admin`select * from app.notification_delivery`,
    );
    for (const secret of [EMAIL, NAME, MEET, 'Фікстура'])
      expect(stored).not.toContain(secret);
  });

  it('rolls back with the business transaction', async () => {
    const id = await interview();
    await expect(
      database.db.transaction(async (tx) => {
        await enqueueCandidateLetter(
          tx,
          { clock },
          { interviewId: id, type: 'TL_INVITE' },
          env,
        );
        throw new Error('business write failed');
      }),
    ).rejects.toThrow('business write failed');
    expect(await rows()).toEqual([]);
  });

  it.each([
    ['NO_EMAIL', 'email = null, email_normalized = null', env],
    ['NO_CONSENT', 'consent_given_on = null', env],
    ['NOT_CONFIGURED', 'email = email', { ...env, COMPANY_NAME: '' }],
  ])(
    '%s leaves one manual invitation and no reminder',
    async (reason, change, environment) => {
      const id = await interview();
      await temporary.admin.unsafe(
        `update app.candidate set ${change} where id = '${candidateId}'`,
      );
      expect(await enqueue(id, 'TL_INVITE', environment)).toEqual([]);
      expect(await rows()).toMatchObject([
        { type: 'TL_INVITE', status: 'MANUAL_REQUIRED', reason_code: reason },
      ]);
    },
  );

  it('skips the invitation on hold and keeps the reminders', async () => {
    const id = await interview();
    await temporary.admin`update app.vacancy set status = 'ON_HOLD' where id = ${vacancyId}`;
    await enqueue(id);
    expect((await rows()).map((r) => [r.status, r.reason_code])).toEqual([
      ['SKIPPED', 'VACANCY_ON_HOLD'],
      ['PENDING', null],
      ['PENDING', null],
    ]);
  });

  it('gives a screening no reminder', async () => {
    const id = await interview('SCREENING');
    await enqueue(id, 'SCREENING_INVITE');
    expect((await rows()).map((r) => r.type)).toEqual(['SCREENING_INVITE']);
  });

  it('cancels the letters of an earlier revision and allows a resend', async () => {
    const id = await interview();
    await enqueue(id);
    await temporary.admin`update app.interview set schedule_revision = 2 where id = ${id}`;
    await enqueue(id, 'TL_CHANGED');
    expect(
      (await rows())
        .filter((r) => r.revision === 1)
        .every((r) => r.status === 'CANCELLED' && r.next_attempt_at === null),
    ).toBe(true);
    expect(await enqueue(id, 'TL_CHANGED', env, 1)).toHaveLength(1);
  });
});

describe('dispatch [PIPE-05, D200-7]', () => {
  it('sends once, records the event and reads the data at send time', async () => {
    const id = await interview();
    await enqueue(id);
    await newEvents();
    await temporary.admin`update app.candidate set full_name = 'Нове Імʼя' where id = ${candidateId}`;
    const send = sender({ ok: true, providerMessageId: 'provider-1' });
    expect(await dispatch(send)).toMatchObject({ sent: 1 });
    expect(await dispatch(send)).toMatchObject({ sent: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]![0];
    expect(message.to).toBe(EMAIL);
    expect(message.text).toContain('Нове Імʼя');
    expect(message.idempotencyKey).toMatch(
      new RegExp(`^${(await invite()).id as string}:[0-9a-f]{12}$`),
    );
    expect(await invite()).toMatchObject({
      status: 'SENT',
      attempts: 1,
      last_error_code: null,
      sent_at: NOW,
    });
    expect(await newEvents()).toEqual(['candidate_email.sent']);
    expect(await findLastReceivedLetter(database.db, id)).toEqual({
      startsAt: START.toISOString(),
      revision: 1,
    });
  });

  it('two dispatchers that overlap send each letter once', async () => {
    const id = await interview();
    await enqueue(id);
    await enqueue(id, 'TL_INVITE', env, 1);
    await enqueue(id, 'TL_INVITE', env, 2);
    const both = gate();
    let inFlight = 0;
    let overlap = 0;
    const send = vi.fn<(message: EmailMessage) => Promise<SendResult>>(
      async () => {
        inFlight += 1;
        overlap = Math.max(overlap, inFlight);
        if (inFlight === 2) both.open();
        await Promise.race([both.opened, pause(3_000)]);
        inFlight -= 1;
        return accepted;
      },
    );
    const [a, b] = await Promise.all([dispatch(send), dispatch(send)]);
    expect(overlap).toBe(2);
    expect(a.sent + b.sent).toBe(3);
    expect(new Set(send.mock.calls.map(([m]) => m.idempotencyKey)).size).toBe(
      3,
    );
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('skips a row that another transaction holds', async () => {
    const id = await interview();
    await enqueue(id);
    await enqueue(id, 'TL_INVITE', env, 1);
    const held = gate();
    const locked = gate();
    const holder = temporary.admin.begin(async (tx) => {
      await tx`select 1 from app.notification_delivery
        where dedupe_key = ${`candidate:TL_INVITE:${id}:1`} for update`;
      locked.open();
      await held.opened;
    });
    await locked.opened;
    const send = sender();
    const run = dispatch(send);
    const first = await Promise.race([run, pause(3_000)]);
    held.open();
    await holder;
    await run;
    expect(first).toMatchObject({ sent: 1 });
  });

  it('a stale worker cannot overwrite the row another worker took over', async () => {
    const id = await interview();
    await enqueue(id);
    await newEvents();
    const slow = gate<SendResult>();
    const slowStarted = gate();
    const stale = dispatch(() => {
      slowStarted.open();
      return slow.opened;
    });
    await slowStarted.opened;
    now = new Date(NOW.getTime() + 2 * MINUTE);
    const taken = gate<SendResult>();
    const takenStarted = gate();
    const owner = dispatch(() => {
      takenStarted.open();
      return taken.opened;
    });
    await takenStarted.opened;
    slow.open(refused('REJECTED'));
    await stale;
    expect(await invite()).toMatchObject({ status: 'PENDING', attempts: 2 });
    expect(await newEvents()).toEqual([]);
    taken.open(accepted);
    await owner;
    expect(await invite()).toMatchObject({ status: 'SENT' });
  });

  it.each([
    [
      'another worker took the lease',
      () =>
        temporary.admin`update app.notification_delivery
          set next_attempt_at = next_attempt_at + interval '1 minute'
          where type = 'TL_INVITE'`,
    ],
    [
      'the letter was cancelled',
      () => cancelDeliveries(database.db, { applicationId }, now),
    ],
  ])('sends nothing when %s after the claim', async (_, interfere) => {
    const id = await interview();
    await enqueue(id);
    let pending = true;
    const db = new Proxy(database.db, {
      get(target, key) {
        if (key !== 'transaction') {
          const value: unknown = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        }
        return async (work: Parameters<typeof target.transaction>[0]) => {
          const result = await target.transaction(work);
          if (pending) {
            pending = false;
            await interfere();
          }
          return result;
        };
      },
    });
    const send = sender();
    await dispatch(send, env, db);
    expect(send).not.toHaveBeenCalled();
  });

  it('does not deadlock with a business write that cancels the letter', async () => {
    const id = await interview();
    await enqueue(id);
    await newEvents();
    const answer = gate<SendResult>();
    const sending = gate();
    const run = dispatch(() => {
      sending.open();
      return answer.opened;
    });
    await sending.opened;
    const business = database.db.transaction(async (tx) => {
      await tx
        .select({ id: application.id })
        .from(application)
        .where(eq(application.id, applicationId))
        .for('update');
      answer.open(accepted);
      await blockedBackend();
      return cancelDeliveries(tx, { applicationId }, now);
    });
    await expect(business).resolves.toBeGreaterThan(0);
    await expect(run).resolves.toMatchObject({ sent: 1 });
    expect(await invite()).toMatchObject({ status: 'SENT' });
    expect(await newEvents()).toEqual(['candidate_email.sent']);
  });

  it('gives a corrected address a new key and the same address the old one', async () => {
    const id = await interview();
    await enqueue(id);
    const send = sender(refused('TIMEOUT'));
    await dispatch(send);
    now = new Date(NOW.getTime() + MINUTE);
    await dispatch(send);
    await temporary.admin`update app.candidate set email = 'fixed@fixture.test',
      email_normalized = 'fixed@fixture.test' where id = ${candidateId}`;
    now = new Date(NOW.getTime() + 6 * MINUTE);
    await dispatch(send);
    const keys = send.mock.calls.map(([m]) => m.idempotencyKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it.each([
    ['sends just before', -1, 'SENT', 1],
    ['stops at', 0, 'FAILED', 0],
  ] as const)(
    'after an unknown result %s 23 hours',
    async (_, offset, status, calls) => {
      const id = await interview();
      await enqueue(id);
      await dispatch(sender(refused('TIMEOUT')));
      await newEvents();
      now = new Date(NOW.getTime() + 23 * 60 * MINUTE + offset);
      const send = sender();
      await dispatch(send);
      expect(send).toHaveBeenCalledTimes(calls);
      expect(await invite()).toMatchObject({
        status,
        last_error_code: status === 'SENT' ? null : 'TIMEOUT',
      });
      expect(await newEvents()).toEqual(
        status === 'SENT' ? ['candidate_email.sent'] : [],
      );
    },
  );

  it('counts the 23 hours of a reminder from its own due time', async () => {
    const id = await interview();
    await enqueue(id);
    await temporary.admin`update app.notification_delivery set last_error_code = 'TIMEOUT',
      status = 'RETRY', attempts = 1 where type = 'TL_REMINDER_24H'`;
    now = new Date(START.getTime() - 2 * 60 * MINUTE);
    const send = sender();
    await dispatch(send);
    expect(send.mock.calls.map(([m]) => m.subject)).toContain(
      'Нагадування про співбесіду · Фікстура',
    );
  });

  it('postpones invitations and reminders while the transport is missing', async () => {
    const id = await interview();
    const broken = { ...env, APP_ENV: 'production', MAILPIT_URL: undefined };
    await enqueue(id, 'TL_INVITE', broken);
    const run = () =>
      dispatchDueDeliveries({
        db: database.db,
        clock,
        requestId: randomUUID(),
        env: broken,
      });
    await run();
    expect(await invite()).toMatchObject({
      status: 'RETRY',
      attempts: 0,
      last_error_code: 'MISCONFIGURED',
    });
    now = new Date(START.getTime() - 24 * 60 * MINUTE);
    await run();
    await run();
    expect(
      (await rows()).filter((r) => r.type === 'TL_REMINDER_24H'),
    ).toMatchObject([
      { status: 'RETRY', attempts: 0, last_error_code: 'MISCONFIGURED' },
    ]);
  });

  it.each([
    ['SCREENING', 'TL_INVITE'],
    ['TL_INTERVIEW', 'SCREENING_INVITE'],
  ] as const)('refuses a %s interview for %s', async (kind, type) => {
    const id = await interview(kind);
    await expect(enqueue(id, type)).rejects.toThrow(
      'CANDIDATE_LETTER_KIND_MISMATCH',
    );
    expect(await rows()).toEqual([]);
  });

  it('after a crash between send and record repeats the same bytes and key', async () => {
    const id = await interview();
    await enqueue(id);
    const sentMessages: EmailMessage[] = [];
    const crash = async (message: EmailMessage): Promise<SendResult> => {
      sentMessages.push(message);
      throw new Error(`lost ${EMAIL}`);
    };
    await dispatch(crash);
    expect(await invite()).toMatchObject({
      status: 'PENDING',
      attempts: 1,
      last_error_code: 'IN_FLIGHT',
    });
    const send = sender();
    await dispatch(send);
    expect(send).not.toHaveBeenCalled();
    now = new Date(NOW.getTime() + 2 * MINUTE);
    await dispatch(send);
    expect(send.mock.calls[0]![0]).toStrictEqual(sentMessages[0]);
    expect(await invite()).toMatchObject({ status: 'SENT', attempts: 2 });
  });

  it('a cancel before the claim sends nothing', async () => {
    const id = await interview();
    await enqueue(id);
    expect(await cancelDeliveries(database.db, { applicationId }, now)).toBe(3);
    const send = sender();
    await dispatch(send);
    expect(send).not.toHaveBeenCalled();
  });

  it('records a letter cancelled during the send as sent', async () => {
    const id = await interview();
    await enqueue(id);
    await dispatch(async () => {
      await cancelDeliveries(database.db, { candidateId }, now);
      return accepted;
    });
    expect(await invite()).toMatchObject({ status: 'SENT' });
  });

  it('does not revive a letter cancelled during a failed send', async () => {
    const id = await interview();
    await enqueue(id);
    await dispatch(async () => {
      await cancelDeliveries(database.db, { interviewId: id }, now);
      return refused('TIMEOUT');
    });
    expect(await invite()).toMatchObject({
      status: 'CANCELLED',
      next_attempt_at: null,
    });
  });

  it.each([
    ['QUOTA', 60],
    ['RATE_LIMITED', 1],
    ['MISCONFIGURED', 15],
  ] as const)(
    '%s spends no attempt and stops the run',
    async (code, minutes) => {
      const id = await interview();
      await enqueue(id);
      await enqueue(id, 'TL_INVITE', env, 1);
      const send = sender(refused(code));
      expect(await dispatch(send)).toMatchObject({ retried: 1 });
      expect(send).toHaveBeenCalledTimes(1);
      expect(
        (await rows()).filter((r) => r.last_error_code === code),
      ).toMatchObject([
        {
          status: 'RETRY',
          attempts: 0,
          next_attempt_at: new Date(NOW.getTime() + minutes * MINUTE),
        },
      ]);
    },
  );

  it.each([
    ['REJECTED', ['candidate_email.failed']],
    ['KEY_REUSED', []],
  ] as const)('%s ends the letter at once', async (code, expected) => {
    const id = await interview();
    await enqueue(id);
    await newEvents();
    await dispatch(sender(refused(code)));
    expect(await invite()).toMatchObject({
      status: 'FAILED',
      last_error_code: code,
    });
    expect(await newEvents()).toEqual(expected);
  });

  it('never calls a letter unsent after an unknown result', async () => {
    const id = await interview();
    await enqueue(id);
    await newEvents();
    await dispatch(sender(refused('TIMEOUT')));
    expect(await invite()).toMatchObject({
      status: 'RETRY',
      attempts: 1,
      next_attempt_at: new Date(NOW.getTime() + MINUTE),
    });
    now = new Date(NOW.getTime() + MINUTE);
    await dispatch(sender(refused('REJECTED')));
    expect(await invite()).toMatchObject({
      status: 'FAILED',
      last_error_code: 'TIMEOUT',
    });
    expect(await newEvents()).toEqual([]);
  });

  it('fails after the eighth attempt', async () => {
    const id = await interview();
    await enqueue(id);
    await newEvents();
    await temporary.admin`update app.notification_delivery set attempts = 8,
      status = 'RETRY' where type = 'TL_INVITE'`;
    const send = sender();
    expect(await dispatch(send)).toMatchObject({ failed: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(await invite()).toMatchObject({ status: 'FAILED', attempts: 8 });
    expect(await newEvents()).toEqual(['candidate_email.failed']);
  });

  it.each([
    [
      'GONE',
      'SKIPPED',
      () =>
        temporary.admin`update app.application set deleted_at = now(), deleted_by = ${ownerId}, delete_reason = 'x' where id = ${applicationId}`,
    ],
    [
      'GONE',
      'SKIPPED',
      () =>
        temporary.admin`update app.candidate set deleted_at = now(), deleted_by = ${ownerId}, delete_reason = 'x' where id = ${candidateId}`,
    ],
    [
      'STALE',
      'SKIPPED',
      () =>
        temporary.admin`update app.interview set schedule_revision = 2 where application_id = ${applicationId}`,
    ],
    [
      'VACANCY_ON_HOLD',
      'SKIPPED',
      () =>
        temporary.admin`update app.vacancy set status = 'ON_HOLD' where id = ${vacancyId}`,
    ],
    [
      'RECRUITER_INACTIVE',
      'SKIPPED',
      () =>
        temporary.admin`update app.app_user set is_active = false, deactivated_at = now() where id = ${ownerId}`,
    ],
    [
      'NO_EMAIL',
      'MANUAL_REQUIRED',
      () =>
        temporary.admin`update app.candidate set email = null, email_normalized = null where id = ${candidateId}`,
    ],
    [
      'NO_CONSENT',
      'MANUAL_REQUIRED',
      () =>
        temporary.admin`update app.candidate set consent_given_on = null where id = ${candidateId}`,
    ],
  ])('%s at send time gives %s', async (reason, status, change) => {
    const id = await interview();
    await enqueue(id);
    await newEvents();
    await change();
    const send = sender();
    expect(await dispatch(send)).toMatchObject({ skipped: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(await invite()).toMatchObject({
      status,
      reason_code: reason,
      next_attempt_at: null,
    });
    expect(await newEvents()).toEqual([]);
  });

  it('skips a reminder that is due without consent, and an expired one', async () => {
    const id = await interview();
    await enqueue(id);
    await temporary.admin`update app.candidate set consent_given_on = null where id = ${candidateId}`;
    now = new Date(START.getTime() - 30 * MINUTE);
    await dispatch(sender());
    expect(
      (await rows()).map((r) => [r.type, r.status, r.reason_code]),
    ).toEqual([
      ['TL_INVITE', 'MANUAL_REQUIRED', 'NO_CONSENT'],
      ['TL_REMINDER_1H', 'SKIPPED', 'NO_CONSENT'],
      ['TL_REMINDER_24H', 'SKIPPED', 'EXPIRED'],
    ]);
  });

  it('turns a due invitation manual when email is switched off', async () => {
    const id = await interview();
    await enqueue(id);
    const send = sender();
    await dispatch(send, { ...env, CANDIDATE_EMAIL_FROM: undefined });
    expect(send).not.toHaveBeenCalled();
    expect(await invite()).toMatchObject({
      status: 'MANUAL_REQUIRED',
      reason_code: 'NOT_CONFIGURED',
    });
  });

  it('keeps address, name, link and key out of logs and event rows', async () => {
    const id = await interview();
    await enqueue(id);
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(logger, level),
    );
    const keys: string[] = [];
    await dispatch(async (message) => {
      keys.push(message.idempotencyKey!);
      throw new Error(`${EMAIL} ${NAME} ${MEET}`);
    });
    await enqueue(id, 'TL_INVITE', env, 1);
    await dispatch(sender(refused('QUOTA')));
    await enqueue(id, 'TL_INVITE', env, 2);
    await dispatch(sender(refused('REJECTED')));
    await enqueue(id, 'TL_INVITE', env, 3);
    await dispatch(sender());
    const written = JSON.stringify([
      spies.flatMap((spy) => spy.mock.calls),
      await temporary.admin`select payload from app.entity_event
        where application_id = ${applicationId}`,
      await temporary.admin`select p.data from app.entity_event_pii p
        join app.entity_event e on e.id = p.event_id
        where e.application_id = ${applicationId} and e.type like 'candidate_email.%'`,
    ]);
    expect(written).toContain('candidate email');
    expect(keys).toHaveLength(1);
    for (const secret of [EMAIL, NAME, MEET, 'jobs@', keys[0]!.split(':')[1]!])
      expect(written).not.toContain(secret);
    spies.forEach((spy) => spy.mockRestore());
  });
});

describe('notifications-dispatch job [ADR-025 7.5]', () => {
  const run = (send: (message: EmailMessage) => Promise<SendResult>) =>
    runNotificationsDispatch(database.db, clock, { env, send });
  const jobRuns = async () =>
    (
      await temporary.admin`select status, attempt, error_code, stats
        from app.job_run where job_name = 'notifications-dispatch'`
    ).map((row) => ({ ...row }));
  const due = async () => {
    const id = await interview();
    await temporary.admin`delete from app.job_run`;
    await enqueue(id);
    return id;
  };

  it('sends once per slot and records the run, also when two calls overlap', async () => {
    await due();
    const send = sender();
    const results = await Promise.all([run(send), run(send)]);
    expect(results.map((result) => result.status).sort()).toEqual([
      'SKIPPED',
      'SUCCEEDED',
    ]);
    expect(await run(send)).toEqual({ status: 'SKIPPED' });
    expect(send).toHaveBeenCalledTimes(1);
    const stats = { sent: 1, retried: 0, failed: 0, skipped: 0, errors: 0 };
    expect(await jobRuns()).toEqual([
      { status: 'SUCCEEDED', attempt: 1, error_code: null, stats },
    ]);
  });

  it('claims nothing after the time budget and can resume in the same slot', async () => {
    await due();
    now = new Date(START.getTime() - 30 * MINUTE);
    const startedAt = now.getTime();
    const send = vi.fn(async () => {
      now = new Date(startedAt + 45_000);
      return accepted;
    });
    expect(await run(send)).toMatchObject({ status: 'FAILED' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await jobRuns()).toMatchObject([{ error_code: 'TIME_BUDGET' }]);
    expect((await rows()).filter((r) => r.status === 'PENDING')).toHaveLength(
      2,
    );
    expect(await run(sender())).toMatchObject({ status: 'SUCCEEDED' });
    expect(await jobRuns()).toMatchObject([{ attempt: 2 }]);
  });

  it('marks the run failed when a row cannot be processed', async () => {
    await due();
    const send = sender();
    const broken = new Proxy(database.db, {
      get: (target, property) => {
        if (property === 'transaction') throw new TypeError('unavailable');
        const value = Reflect.get(target, property) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    expect(
      await runNotificationsDispatch(broken, clock, { env, send }),
    ).toMatchObject({ status: 'FAILED' });
    expect(send).not.toHaveBeenCalled();
    expect(await jobRuns()).toMatchObject([
      { status: 'FAILED', error_code: 'ROW_FAILURES' },
    ]);
  });

  it('warns with the row id only when a due row is older than 30 minutes', async () => {
    await due();
    const warn = vi.spyOn(logger, 'warn');
    const overdue = () =>
      warn.mock.calls.filter((call) => call[1] === 'candidate email overdue');
    now = new Date(NOW.getTime() + 30 * MINUTE);
    await run(sender(refused('UNAVAILABLE')));
    expect(overdue()).toEqual([]);
    await temporary.admin`update app.notification_delivery set next_attempt_at = ${NOW}
      where type = 'TL_INVITE'`;
    const { id } = await invite();
    now = new Date(NOW.getTime() + 40 * MINUTE);
    await run(sender());
    expect(overdue()).toEqual([
      [
        { jobName: 'notifications-dispatch', deliveryId: id },
        'candidate email overdue',
      ],
    ]);
    warn.mockRestore();
  });
});
