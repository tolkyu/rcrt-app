import 'server-only';
import type { CandidateCursor } from '../../lib/schemas/candidate';
import { open, seal } from './sealed-token';

const LIST_LABEL = 'hiring:candidate-cursor:v1';
const HISTORY_LABEL = 'hiring:candidate-history-cursor:v1';
const LIST_BODY_BYTES = 24;
const HISTORY_BODY_BYTES = 16;
const MIN_TIME = -62_135_596_800_000;
const MAX_TIME = 253_402_300_799_999;

const timeOf = (body: Buffer): number | null => {
  const time = Number(body.readBigInt64BE(0));
  return Number.isSafeInteger(time) && time >= MIN_TIME && time <= MAX_TIME
    ? time
    : null;
};

export function sealCandidateCursor(
  cursor: CandidateCursor,
  secret: string,
): string {
  const body = Buffer.alloc(LIST_BODY_BYTES);
  body.writeBigInt64BE(BigInt(cursor.lastActivityAt.getTime()), 0);
  Buffer.from(cursor.id.replaceAll('-', ''), 'hex').copy(body, 8);
  return seal(LIST_LABEL, '', body, secret);
}

export function openCandidateCursor(
  token: string,
  secret: string,
): CandidateCursor | null {
  const body = open(LIST_LABEL, '', LIST_BODY_BYTES, token, secret);
  if (!body) return null;
  const time = timeOf(body);
  if (time === null) return null;
  const hex = body.subarray(8).toString('hex');
  return {
    lastActivityAt: new Date(time),
    id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
  };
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
