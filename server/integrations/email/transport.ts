import 'server-only';
import {
  candidateEmailFromSchema,
  companyNameSchema,
  headerAddressPattern,
  headerBreakPattern,
} from '@/lib/env';

export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly from?: { readonly email: string; readonly name: string };
  readonly replyTo?: string;
  readonly attachments?: readonly {
    readonly filename: string;
    readonly contentType: string;
    readonly content: string;
  }[];
  readonly idempotencyKey?: string;
}

export type SendErrorCode =
  | 'QUOTA'
  | 'RATE_LIMITED'
  | 'MISCONFIGURED'
  | 'REJECTED'
  | 'KEY_REUSED'
  | 'TIMEOUT'
  | 'UNAVAILABLE';

export type SendResult =
  | { readonly ok: true; readonly providerMessageId: string | null }
  | {
      readonly ok: false;
      readonly errorCode: SendErrorCode;
      readonly retryable: boolean;
    };

export type SendEmail = (message: EmailMessage) => Promise<boolean>;

type EmailSetting = 'EMAIL_FROM' | 'MAILPIT_URL' | 'RESEND_API_KEY';

export class EmailConfigurationError extends Error {
  override readonly name = 'EmailConfigurationError';
  constructor(readonly code: EmailSetting) {
    super(`Invalid email configuration: ${code}`);
  }
}

type Env = Record<string, string | undefined>;

type Provider =
  | { readonly kind: 'mailpit'; readonly url: string }
  | { readonly kind: 'resend'; readonly apiKey: string };

const TIMEOUT_MS = 10_000;
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
const idempotencyKeyPattern = /^[\x21-\x7e]{1,256}$/;
const quotaErrors = new Set(['daily_quota_exceeded', 'monthly_quota_exceeded']);

function provider(env: Env): Provider {
  const mailpit = env.MAILPIT_URL;
  if (mailpit && (env.APP_ENV === 'local' || env.APP_ENV === 'test')) {
    if (!loopback.has(new URL(mailpit).hostname))
      throw new EmailConfigurationError('MAILPIT_URL');
    return { kind: 'mailpit', url: new URL('/api/v1/send', mailpit).href };
  }
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) throw new EmailConfigurationError('RESEND_API_KEY');
  return { kind: 'resend', apiKey };
}

function defaultSender(env: Env): { email: string; name: string } {
  const from = env.EMAIL_FROM;
  if (!from || !/^[^\s@<>]+@[^\s@<>]+$/.test(from))
    throw new EmailConfigurationError('EMAIL_FROM');
  return { email: from, name: 'Hiring' };
}

type Outgoing = EmailMessage & {
  readonly from: { readonly email: string; readonly name: string };
};

function hasSafeHeaders(message: Outgoing): boolean {
  const addresses = [message.to, message.from.email, message.replyTo];
  const lines = [
    message.subject,
    message.from.name,
    ...(message.attachments ?? []).flatMap((file) => [
      file.filename,
      file.contentType,
    ]),
  ];
  return (
    addresses.every(
      (value) => value === undefined || headerAddressPattern.test(value),
    ) &&
    lines.every((value) => !headerBreakPattern.test(value)) &&
    (message.idempotencyKey === undefined ||
      idempotencyKeyPattern.test(message.idempotencyKey))
  );
}

function mailbox({ email, name }: Outgoing['from']): string {
  const display = /["(),.:;<>@[\\\]]/.test(name)
    ? `"${name.replace(/["\\]/g, '\\$&')}"`
    : name;
  return `${display} <${email}>`;
}

function request(target: Provider, message: Outgoing) {
  const { from, to, replyTo, subject, html, text, attachments } = message;
  if (target.kind === 'mailpit')
    return {
      url: target.url,
      headers: { 'content-type': 'application/json' },
      body: {
        From: { Email: from.email, Name: from.name },
        To: [{ Email: to }],
        Subject: subject,
        HTML: html,
        Text: text,
        ReplyTo: replyTo === undefined ? undefined : [{ Email: replyTo }],
        Attachments: attachments?.map((file) => ({
          Filename: file.filename,
          ContentType: file.contentType,
          Content: file.content,
        })),
      },
    };
  return {
    url: 'https://api.resend.com/emails',
    headers: {
      authorization: `Bearer ${target.apiKey}`,
      'content-type': 'application/json',
      ...(message.idempotencyKey === undefined
        ? {}
        : { 'idempotency-key': message.idempotencyKey }),
    },
    body: {
      from: mailbox(from),
      to: [to],
      subject,
      html,
      text,
      reply_to: replyTo,
      attachments: attachments?.map((file) => ({
        filename: file.filename,
        content_type: file.contentType,
        content: file.content,
      })),
    },
  };
}

function failure(errorCode: SendErrorCode): SendResult {
  return {
    ok: false,
    errorCode,
    retryable: errorCode !== 'REJECTED' && errorCode !== 'KEY_REUSED',
  };
}

async function stringField(
  response: Response,
  field: string,
): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return null;
    const value: unknown = Reflect.get(body, field);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

async function errorResult(response: Response): Promise<SendResult> {
  const { status } = response;
  if (status >= 500) return failure('UNAVAILABLE');
  if (status === 408) return failure('TIMEOUT');
  if (status === 401 || status === 403) return failure('MISCONFIGURED');
  const name = await stringField(response, 'name');
  if (status === 429)
    return failure(quotaErrors.has(name ?? '') ? 'QUOTA' : 'RATE_LIMITED');
  if (status === 409 && name === 'concurrent_idempotent_requests')
    return failure('UNAVAILABLE');
  if (status === 409 && name === 'invalid_idempotent_request')
    return failure('KEY_REUSED');
  return failure('REJECTED');
}

async function deliver(
  target: Provider,
  message: Outgoing,
): Promise<SendResult> {
  const { url, headers, body } = request(target, message);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return await errorResult(response);
    return {
      ok: true,
      providerMessageId: await stringField(
        response,
        target.kind === 'mailpit' ? 'ID' : 'id',
      ),
    };
  } catch (error) {
    return failure(
      error instanceof Error && error.name === 'TimeoutError'
        ? 'TIMEOUT'
        : 'UNAVAILABLE',
    );
  }
}

export function createEmailSender(env: Env = process.env) {
  const target = provider(env);
  return async (message: EmailMessage): Promise<SendResult> => {
    const outgoing = {
      ...message,
      from: message.from ?? defaultSender(env),
    };
    return hasSafeHeaders(outgoing)
      ? deliver(target, outgoing)
      : failure('REJECTED');
  };
}

let sender: ReturnType<typeof createEmailSender> | undefined;
export const sendEmail: SendEmail = async (message) => {
  sender ??= createEmailSender();
  return (await sender(message)).ok;
};

export function candidateEmailConfig(
  env: Env,
): { readonly companyName: string; readonly from: string } | null {
  const companyName = companyNameSchema.parse(env.COMPANY_NAME);
  const from = candidateEmailFromSchema.parse(env.CANDIDATE_EMAIL_FROM);
  if (!companyName || !from) return null;
  try {
    provider(env);
  } catch {
    return null;
  }
  return { companyName, from };
}
