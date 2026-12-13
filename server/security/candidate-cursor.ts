import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';
import type { CandidateCursor } from '../../lib/schemas/candidate';

import type { VacancyApplicationState } from '../../lib/schemas/vacancy-application';
import type { AuthContext } from '../authz/context';

const LIST_LABEL = 'hiring:candidate-cursor:v1';
const APPLICATION_LABEL = 'hiring:vacancy-application-cursor:v2';
const HISTORY_LABEL = 'hiring:candidate-history-cursor:v1';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const LIST_BODY_BYTES = 24;
const HISTORY_BODY_BYTES = 16;
const APPLICATION_BODY_BYTES = 24;
const MIN_TIME = -62_135_596_800_000;
const MAX_TIME = 253_402_300_799_999;
const MIN_MICROSECONDS = BigInt(MIN_TIME) * 1000n;
const MAX_MICROSECONDS = BigInt(MAX_TIME) * 1000n + 999n;
const APPLICATION_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const APPLICATION_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const cursorKey = (secret: string, label: string) =>
  createHmac('sha256', secret).update(label).digest();

const aadOf = (label: string, context: string) =>
  Buffer.from(context ? `${label}:${context}` : label);

function seal(
  label: string,
  context: string,
  body: Buffer,
  secret: string,
): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', cursorKey(secret, label), nonce);
  cipher.setAAD(aadOf(label, context));
  const sealed = Buffer.concat([cipher.update(body), cipher.final()]);
  return Buffer.concat([nonce, sealed, cipher.getAuthTag()]).toString(
    'base64url',
  );
}

function open(
  label: string,
  context: string,
  bodyBytes: number,
  token: string,
  secret: string,
): Buffer | null {
  const total = NONCE_BYTES + bodyBytes + TAG_BYTES;
  const raw = Buffer.from(token, 'base64url');
  if (raw.length !== total || raw.toString('base64url') !== token) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      cursorKey(secret, label),
      raw.subarray(0, NONCE_BYTES),
    );
    decipher.setAAD(aadOf(label, context));
    decipher.setAuthTag(raw.subarray(total - TAG_BYTES));
    return Buffer.concat([
      decipher.update(raw.subarray(NONCE_BYTES, total - TAG_BYTES)),
      decipher.final(),
    ]);
  } catch {
    return null;
  }
}

const timeOf = (body: Buffer): number | null => {
  const time = Number(body.readBigInt64BE(0));
  return Number.isSafeInteger(time) && time >= MIN_TIME && time <= MAX_TIME
    ? time
    : null;
};

const listBody = (cursor: CandidateCursor): Buffer => {
  const body = Buffer.alloc(LIST_BODY_BYTES);
  body.writeBigInt64BE(BigInt(cursor.lastActivityAt.getTime()), 0);
  Buffer.from(cursor.id.replaceAll('-', ''), 'hex').copy(body, 8);
  return body;
};

const listCursorOf = (body: Buffer | null): CandidateCursor | null => {
  if (!body) return null;
  const time = timeOf(body);
  if (time === null) return null;
  const hex = body.subarray(8).toString('hex');
  return {
    lastActivityAt: new Date(time),
    id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
  };
};

export function sealCandidateCursor(
  cursor: CandidateCursor,
  secret: string,
): string {
  return seal(LIST_LABEL, '', listBody(cursor), secret);
}

export function openCandidateCursor(
  token: string,
  secret: string,
): CandidateCursor | null {
  return listCursorOf(open(LIST_LABEL, '', LIST_BODY_BYTES, token, secret));
}

export interface ApplicationCursorContext {
  readonly vacancyId: string;
  readonly state: VacancyApplicationState;
  readonly auth: AuthContext;
}

export interface ApplicationCursorPosition {
  readonly lastActivityAt: string;
  readonly id: string;
}

function applicationTime(value: string): bigint | null {
  if (!APPLICATION_TIMESTAMP.test(value) || value.startsWith('0000-'))
    return null;
  const millisecondsText = `${value.slice(0, 23)}Z`;
  const date = new Date(millisecondsText);
  const milliseconds = date.getTime();
  if (!Number.isFinite(milliseconds) || date.toISOString() !== millisecondsText)
    return null;
  const time = BigInt(milliseconds) * 1000n + BigInt(value.slice(23, 26));
  return time >= MIN_MICROSECONDS && time <= MAX_MICROSECONDS ? time : null;
}

function applicationBody(cursor: ApplicationCursorPosition): Buffer {
  const time = applicationTime(cursor.lastActivityAt);
  if (time === null || !APPLICATION_UUID.test(cursor.id))
    throw new RangeError('Invalid application cursor position');
  const body = Buffer.alloc(APPLICATION_BODY_BYTES);
  body.writeBigInt64BE(time, 0);
  Buffer.from(cursor.id.replaceAll('-', ''), 'hex').copy(body, 8);
  return body;
}

function applicationCursorOf(
  body: Buffer | null,
): ApplicationCursorPosition | null {
  if (!body) return null;
  const time = body.readBigInt64BE(0);
  if (time < MIN_MICROSECONDS || time > MAX_MICROSECONDS) return null;
  const remainder = ((time % 1000n) + 1000n) % 1000n;
  const milliseconds = (time - remainder) / 1000n;
  const date = new Date(Number(milliseconds)).toISOString();
  const hex = body.subarray(8).toString('hex');
  return {
    lastActivityAt: `${date.slice(0, -1)}${remainder.toString().padStart(3, '0')}Z`,
    id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
  };
}

const applicationContext = ({
  vacancyId,
  state,
  auth,
}: ApplicationCursorContext) =>
  JSON.stringify([
    vacancyId,
    state,
    auth.userId,
    ['application.read', 'candidate.read', 'vacancy.read'].map((permission) =>
      [...auth.grants.entries()]
        .filter(([code]) => code === permission)
        .flatMap(([, grants]) =>
          grants.map(({ scope, verticalIds }) => [
            scope.kind,
            'stage' in scope ? scope.stage : '',
            verticalIds === 'ALL' ? 'ALL' : [...verticalIds].sort(),
          ]),
        )
        .map((grant) => JSON.stringify(grant))
        .sort(),
    ),
  ]);

export function sealApplicationCursor(
  cursor: ApplicationCursorPosition,
  context: ApplicationCursorContext,
  secret: string,
): string {
  return seal(
    APPLICATION_LABEL,
    applicationContext(context),
    applicationBody(cursor),
    secret,
  );
}

export function openApplicationCursor(
  token: string,
  context: ApplicationCursorContext,
  secret: string,
): ApplicationCursorPosition | null {
  if (
    token.length !==
    Math.ceil(((NONCE_BYTES + APPLICATION_BODY_BYTES + TAG_BYTES) * 4) / 3)
  )
    return null;
  return applicationCursorOf(
    open(
      APPLICATION_LABEL,
      applicationContext(context),
      APPLICATION_BODY_BYTES,
      token,
      secret,
    ),
  );
}

export interface HistoryCursor {
  readonly occurredAt: Date;
  readonly eventId: bigint;
}

export function sealHistoryCursor(
  cursor: HistoryCursor,
  context: string,
  secret: string,
): string {
  const body = Buffer.alloc(HISTORY_BODY_BYTES);
  body.writeBigInt64BE(BigInt(cursor.occurredAt.getTime()), 0);
  body.writeBigInt64BE(cursor.eventId, 8);
  return seal(HISTORY_LABEL, context, body, secret);
}

export function openHistoryCursor(
  token: string,
  context: string,
  secret: string,
): HistoryCursor | null {
  const body = open(HISTORY_LABEL, context, HISTORY_BODY_BYTES, token, secret);
  if (!body) return null;
  const time = timeOf(body);
  const eventId = body.readBigInt64BE(8);
  if (time === null || eventId < 1n) return null;
  return { occurredAt: new Date(time), eventId };
}
