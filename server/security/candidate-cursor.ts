import 'server-only';
import type { CandidateCursor } from '../../lib/schemas/candidate';
import type { VacancyApplicationState } from '../../lib/schemas/vacancy-application';
import type { AuthContext } from '../authz/context';
import { open, seal, sealedTokenLength } from './sealed-token';

const LIST_LABEL = 'hiring:candidate-cursor:v1';
const APPLICATION_LABEL = 'hiring:vacancy-application-cursor:v2';
const HISTORY_LABEL = 'hiring:candidate-history-cursor:v1';
const COMMENT_LABEL = 'hiring:comment-cursor:v1';
const SUGGESTION_LABEL = 'hiring:clone-suggestion-cursor:v1';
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

const timeOf = (body: Buffer): number | null => {
  const time = Number(body.readBigInt64BE(0));
  return Number.isSafeInteger(time) && time >= MIN_TIME && time <= MAX_TIME
    ? time
    : null;
};

function timeIdBody(at: Date, id: string): Buffer {
  const body = Buffer.alloc(LIST_BODY_BYTES);
  body.writeBigInt64BE(BigInt(at.getTime()), 0);
  Buffer.from(id.replaceAll('-', ''), 'hex').copy(body, 8);
  return body;
}

function timeIdOf(body: Buffer | null): { at: Date; id: string } | null {
  if (!body) return null;
  const time = timeOf(body);
  if (time === null) return null;
  const hex = body.subarray(8).toString('hex');
  return {
    at: new Date(time),
    id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
  };
}

export function sealCandidateCursor(
  cursor: CandidateCursor,
  secret: string,
): string {
  return seal(
    LIST_LABEL,
    '',
    timeIdBody(cursor.lastActivityAt, cursor.id),
    secret,
  );
}

export function openCandidateCursor(
  token: string,
  secret: string,
): CandidateCursor | null {
  const found = timeIdOf(open(LIST_LABEL, '', LIST_BODY_BYTES, token, secret));
  return found && { lastActivityAt: found.at, id: found.id };
}

export function sealCloneSuggestionCursor(
  cursor: { readonly rejectedOn: string; readonly candidateId: string },
  vacancyId: string,
  userId: string,
  secret: string,
): string {
  return seal(
    SUGGESTION_LABEL,
    `${vacancyId}:${userId}`,
    timeIdBody(new Date(cursor.rejectedOn), cursor.candidateId),
    secret,
  );
}

export function openCloneSuggestionCursor(
  token: string,
  vacancyId: string,
  userId: string,
  secret: string,
): { rejectedOn: string; candidateId: string } | null {
  const found = timeIdOf(
    open(
      SUGGESTION_LABEL,
      `${vacancyId}:${userId}`,
      LIST_BODY_BYTES,
      token,
      secret,
    ),
  );
  return (
    found && {
      rejectedOn: found.at.toISOString().slice(0, 10),
      candidateId: found.id,
    }
  );
}

export function sealCommentCursor(
  cursor: { readonly createdAt: Date; readonly id: string },
  applicationId: string,
  secret: string,
): string {
  return seal(
    COMMENT_LABEL,
    applicationId,
    timeIdBody(cursor.createdAt, cursor.id),
    secret,
  );
}

export function openCommentCursor(
  token: string,
  applicationId: string,
  secret: string,
): { createdAt: Date; id: string } | null {
  const found = timeIdOf(
    open(COMMENT_LABEL, applicationId, LIST_BODY_BYTES, token, secret),
  );
  return found && { createdAt: found.at, id: found.id };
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
  if (token.length !== sealedTokenLength(APPLICATION_BODY_BYTES)) return null;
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
