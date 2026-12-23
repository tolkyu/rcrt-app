import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { createDatabase } from '../../server/db';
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
) =>
  dispatchDueDeliveries({
    db: database.db,
    clock,
    requestId: randomUUID(),
    env: environment,
    send,
  });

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
    expect(message.idempotencyKey).toBe((await invite()).id);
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

  it('two dispatchers send each letter once', async () => {
    const id = await interview();
    await enqueue(id);
    await enqueue(id, 'TL_INVITE', env, 1);
    await enqueue(id, 'TL_INVITE', env, 2);
    const send = sender();
    const [a, b] = await Promise.all([dispatch(send), dispatch(send)]);
    expect(a.sent + b.sent).toBe(3);
    expect(new Set(send.mock.calls.map(([m]) => m.idempotencyKey)).size).toBe(
      3,
    );
    expect(send).toHaveBeenCalledTimes(3);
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

  it('logs no address, name or link, also when the send throws', async () => {
    const id = await interview();
    await enqueue(id);
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(logger, level),
    );
    await dispatch(async () => {
      throw new Error(`${EMAIL} ${NAME} ${MEET}`);
    });
    await enqueue(id, 'TL_INVITE', env, 1);
    await dispatch(sender(refused('QUOTA')));
    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(logged).toContain('candidate email');
    for (const secret of [EMAIL, NAME, MEET, 'jobs@'])
      expect(logged).not.toContain(secret);
    spies.forEach((spy) => spy.mockRestore());
  });
});
