import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from '@/instrumentation';
import { parseEnv, parseRuntimeEnv } from '@/lib/env';
import {
  candidateEmailConfig,
  createEmailSender,
  EmailConfigurationError,
  type EmailMessage,
} from '@/server/integrations/email/transport';
import { logger } from '@/server/observability/logger';

const mailpit = {
  APP_ENV: 'local',
  MAILPIT_URL: 'http://127.0.0.1:55324',
  EMAIL_FROM: 'auth@fixture.test',
};
const resend = {
  APP_ENV: 'production',
  RESEND_API_KEY: 're_fixture_key_value',
  EMAIL_FROM: 'auth@fixture.test',
};
const login: EmailMessage = {
  to: 'person@fixture.test',
  subject: 'Тема',
  html: '<p>Текст</p>',
  text: 'Текст',
};
const letter: EmailMessage = {
  ...login,
  from: { email: 'jobs@fixture.test', name: 'Фікстура · рекрутинг' },
  replyTo: 'recruiter@fixture.test',
  attachments: [
    {
      filename: 'interview.ics',
      contentType: 'text/calendar; charset=utf-8',
      content: 'QkVHSU4=',
    },
  ],
  idempotencyKey: '7d0f2f4e-0000-4000-8000-000000000001',
};

const fetchMock = vi.fn<typeof fetch>();
const respond = (status: number, body: unknown = {}) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
const sent = () => {
  const [url, init] = fetchMock.mock.calls[0]!;
  return {
    url,
    headers: init?.headers,
    body: JSON.parse(String(init?.body)) as unknown,
    signal: init?.signal,
  };
};

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('login mail is unchanged', () => {
  const load = async (env: Record<string, string>) => {
    vi.stubEnv('MAILPIT_URL', '');
    vi.stubEnv('RESEND_API_KEY', '');
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    return (await import('@/server/integrations/email/transport')).sendEmail;
  };

  it('sends the same Mailpit request and returns true', async () => {
    respond(200, { ID: 'abc' });
    const sendEmail = await load(mailpit);
    await expect(sendEmail(login)).resolves.toBe(true);
    expect(sent().url).toBe('http://127.0.0.1:55324/api/v1/send');
    expect(sent().headers).toEqual({ 'content-type': 'application/json' });
    expect(sent().body).toStrictEqual({
      From: { Email: 'auth@fixture.test', Name: 'Hiring' },
      To: [{ Email: 'person@fixture.test' }],
      Subject: 'Тема',
      HTML: '<p>Текст</p>',
      Text: 'Текст',
    });
  });

  it('sends the same Resend request and returns true', async () => {
    respond(200, { id: 'abc' });
    const sendEmail = await load(resend);
    await expect(sendEmail(login)).resolves.toBe(true);
    expect(sent().url).toBe('https://api.resend.com/emails');
    expect(sent().headers).toEqual({
      authorization: 'Bearer re_fixture_key_value',
      'content-type': 'application/json',
    });
    expect(sent().body).toStrictEqual({
      from: 'Hiring <auth@fixture.test>',
      to: ['person@fixture.test'],
      subject: 'Тема',
      html: '<p>Текст</p>',
      text: 'Текст',
    });
  });

  it('refuses to follow a redirect', async () => {
    respond(200);
    await createEmailSender(resend)(login);
    expect(fetchMock.mock.calls[0]![1]?.redirect).toBe('error');
  });

  it('returns false on a provider or network failure', async () => {
    const sendEmail = await load(resend);
    respond(500);
    await expect(sendEmail(login)).resolves.toBe(false);
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(sendEmail(login)).resolves.toBe(false);
  });

  it('rejects with the setting name when the sender is not configured', async () => {
    const sendEmail = await load({ ...resend, EMAIL_FROM: '' });
    await expect(sendEmail(login)).rejects.toMatchObject({
      name: 'EmailConfigurationError',
      code: 'EMAIL_FROM',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('createEmailSender', () => {
  it('maps sender, reply-to and attachment for Mailpit', async () => {
    respond(200, { ID: 'mail-1' });
    await expect(createEmailSender(mailpit)(letter)).resolves.toEqual({
      ok: true,
      providerMessageId: 'mail-1',
    });
    expect(sent().headers).toEqual({ 'content-type': 'application/json' });
    expect(sent().body).toMatchObject({
      From: { Email: 'jobs@fixture.test', Name: 'Фікстура · рекрутинг' },
      ReplyTo: [{ Email: 'recruiter@fixture.test' }],
      Attachments: [
        {
          Filename: 'interview.ics',
          ContentType: 'text/calendar; charset=utf-8',
          Content: 'QkVHSU4=',
        },
      ],
    });
  });

  it('maps reply-to, attachment and idempotency key for Resend', async () => {
    respond(200, { id: 'msg-1' });
    await expect(createEmailSender(resend)(letter)).resolves.toEqual({
      ok: true,
      providerMessageId: 'msg-1',
    });
    expect(sent().headers).toMatchObject({
      'idempotency-key': letter.idempotencyKey,
    });
    expect(sent().body).toMatchObject({
      from: 'Фікстура · рекрутинг <jobs@fixture.test>',
      reply_to: 'recruiter@fixture.test',
      attachments: [
        {
          filename: 'interview.ics',
          content_type: 'text/calendar; charset=utf-8',
          content: 'QkVHSU4=',
        },
      ],
    });
    expect(sent().signal).toBeInstanceOf(AbortSignal);
  });

  it('needs no login sender when the message has its own', async () => {
    respond(200);
    await expect(
      createEmailSender({ ...resend, EMAIL_FROM: undefined })(letter),
    ).resolves.toEqual({ ok: true, providerMessageId: null });
  });

  it('quotes a display name with address specials', async () => {
    respond(200);
    await createEmailSender(resend)({
      ...letter,
      from: { email: 'jobs@fixture.test', name: 'A "B", <x@y.test>' },
    });
    expect(sent().body).toMatchObject({
      from: '"A \\"B\\", <x@y.test>" <jobs@fixture.test>',
    });
  });

  it.each<[string, Partial<EmailMessage>]>([
    ['subject', { subject: 'Тема\r\nBcc: x@fixture.test' }],
    ['subject separator', { subject: 'Тема\u2028далі' }],
    ['sender name', { from: { email: 'jobs@fixture.test', name: 'A\nB' } }],
    ['sender address', { from: { email: 'a@b.test>\r\n', name: 'A' } }],
    ['reply-to', { replyTo: 'a@fixture.test\r\nBcc: x@fixture.test' }],
    ['reply-to list', { replyTo: 'a@fixture.test,x@fixture.test' }],
    ['recipient', { to: 'a@fixture.test\nx' }],
    [
      'file name',
      {
        attachments: [
          { filename: 'a\r\n.ics', contentType: 'text/calendar', content: '' },
        ],
      },
    ],
    [
      'content type',
      {
        attachments: [
          { filename: 'a.ics', contentType: 'text/calendar\n', content: '' },
        ],
      },
    ],
    ['idempotency key', { idempotencyKey: 'a\r\nb' }],
  ])('refuses an unsafe %s without sending', async (_, override) => {
    for (const env of [mailpit, resend])
      await expect(
        createEmailSender(env)({ ...letter, ...override }),
      ).resolves.toEqual({
        ok: false,
        errorCode: 'REJECTED',
        retryable: false,
      });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [429, 'daily_quota_exceeded', 'QUOTA', true],
    [429, 'monthly_quota_exceeded', 'QUOTA', true],
    [429, 'rate_limit_exceeded', 'RATE_LIMITED', true],
    [500, 'application_error', 'UNAVAILABLE', true],
    [408, '', 'TIMEOUT', true],
    [409, 'concurrent_idempotent_requests', 'UNAVAILABLE', true],
    [409, 'invalid_idempotent_request', 'KEY_REUSED', false],
    [422, 'validation_error', 'REJECTED', false],
    [401, 'missing_api_key', 'MISCONFIGURED', true],
    [403, 'validation_error', 'MISCONFIGURED', true],
  ])(
    'maps %i %s to %s without provider text',
    async (status, name, errorCode, retryable) => {
      respond(status, { name, message: `no ${login.to}` });
      await expect(createEmailSender(resend)(letter)).resolves.toStrictEqual({
        ok: false,
        errorCode,
        retryable,
      });
    },
  );

  it.each([
    [new DOMException('slow', 'TimeoutError'), 'TIMEOUT'],
    [new TypeError(`bad header ${resend.RESEND_API_KEY}`), 'UNAVAILABLE'],
  ])('maps a thrown %s', async (error, errorCode) => {
    fetchMock.mockRejectedValue(error);
    await expect(createEmailSender(resend)(letter)).resolves.toStrictEqual({
      ok: false,
      errorCode,
      retryable: true,
    });
  });

  it('writes nothing to the console or the shared logger', async () => {
    const spies = [
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
        vi.spyOn(console, method),
      ),
      ...(['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const).map(
        (method) => vi.spyOn(logger, method),
      ),
    ];
    respond(200, { id: 'msg-1' });
    await createEmailSender(resend)(letter);
    respond(403, { name: 'validation_error', message: login.to });
    await createEmailSender(resend)(letter);
    fetchMock.mockRejectedValue(new TypeError(login.to));
    await createEmailSender(resend)(letter);
    await createEmailSender(resend)({ ...letter, subject: `a\n${login.to}` });
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it.each([
    [{ ...resend, RESEND_API_KEY: undefined }, 'RESEND_API_KEY'],
    [{ ...mailpit, MAILPIT_URL: 'http://mail.example.com' }, 'MAILPIT_URL'],
    [{ ...mailpit, APP_ENV: 'production' }, 'RESEND_API_KEY'],
  ] as const)('refuses an unusable transport %j', (env, code) => {
    expect(() => createEmailSender(env)).toThrow(
      new EmailConfigurationError(code),
    );
  });
});

describe('candidate email switch', () => {
  const on = {
    ...mailpit,
    COMPANY_NAME: '  Фікстура  ',
    CANDIDATE_EMAIL_FROM: 'jobs@fixture.test',
  };

  it('is on with a company name and a sender', () => {
    expect(candidateEmailConfig(on)).toEqual({
      companyName: 'Фікстура',
      from: 'jobs@fixture.test',
    });
  });

  it.each([
    { COMPANY_NAME: undefined },
    { COMPANY_NAME: '   ' },
    { COMPANY_NAME: 'a'.repeat(101) },
    { COMPANY_NAME: 'A\r\nBcc: x' },
    { COMPANY_NAME: 'A\u202Eb' },
    { COMPANY_NAME: 'A\u200Bb' },
    { COMPANY_NAME: '\u3164' },
    { COMPANY_NAME: '\uFE0F' },
    { CANDIDATE_EMAIL_FROM: 'jobs@localhost' },
    { CANDIDATE_EMAIL_FROM: 'jobs..x@fixture.test' },
    { CANDIDATE_EMAIL_FROM: undefined },
    { CANDIDATE_EMAIL_FROM: '' },
    { CANDIDATE_EMAIL_FROM: 'Name <jobs@fixture.test>' },
  ])('is off for %j', (override) => {
    expect(candidateEmailConfig({ ...on, ...override })).toBeNull();
  });

  it.each([
    { MAILPIT_URL: undefined },
    { MAILPIT_URL: 'http://mail.example.com' },
  ])('stays switched on when only the transport is missing: %j', (override) => {
    expect(candidateEmailConfig({ ...on, ...override })).not.toBeNull();
  });

  const base = {
    APP_ENV: 'local',
    APP_URL: 'http://localhost:3000',
    SUPABASE_URL: 'http://127.0.0.1:55321',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture_value_0001',
    SUPABASE_SECRET_KEY: 'sb_secret_fixture_value_000000001',
    AUTH_RATE_LIMIT_SECRET: 'fixture-rate-limit-secret-of-32-chars!',
    EMAIL_FROM: 'auth@fixture.test',
    DATABASE_URL: 'postgresql://app_rw:password@127.0.0.1:55322/postgres',
  };
  it('never stops the boot on a missing or invalid value', () => {
    expect(parseRuntimeEnv(base).COMPANY_NAME).toBeUndefined();
    const invalid = parseEnv({
      ...base,
      COMPANY_NAME: 'a'.repeat(101),
      CANDIDATE_EMAIL_FROM: 'not-an-address',
    });
    expect(invalid.COMPANY_NAME).toBeUndefined();
    expect(invalid.CANDIDATE_EMAIL_FROM).toBeUndefined();
  });

  it('warns at boot with the variable name only', async () => {
    const shared = (await import('@/server/observability/logger')).logger;
    const warn = vi.spyOn(shared, 'warn').mockImplementation(() => {});
    for (const [name, value] of Object.entries({
      ...base,
      NEXT_RUNTIME: 'nodejs',
      COMPANY_NAME: 'Secret\u202EName',
      CANDIDATE_EMAIL_FROM: 'secret-not-an-address',
    }))
      vi.stubEnv(name, value);
    await register();
    expect(warn.mock.calls).toEqual([
      [{ setting: 'COMPANY_NAME' }, 'candidate email setting rejected'],
      [{ setting: 'CANDIDATE_EMAIL_FROM' }, 'candidate email setting rejected'],
    ]);

    warn.mockClear();
    vi.stubEnv('COMPANY_NAME', '  ');
    vi.stubEnv('CANDIDATE_EMAIL_FROM', 'jobs@fixture.test');
    await register();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
