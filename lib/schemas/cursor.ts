import { z } from 'zod';

export const MAX_BIGINT_ID = 2n ** 63n - 1n;
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)_(\d{1,19})$/;

/** Keyset position `(occurred_at, id)` for lists ordered newest first by a bigint id. */
export interface TimeIdCursor {
  readonly occurredAt: Date;
  readonly id: bigint;
}

export function encodeTimeIdCursor(cursor: TimeIdCursor): string {
  return `${cursor.occurredAt.toISOString()}_${cursor.id.toString()}`;
}

/** `null` for anything not produced by `encodeTimeIdCursor`: impossible dates and ids beyond bigint. */
export function decodeTimeIdCursor(value: string): TimeIdCursor | null {
  const match = CURSOR.exec(value);
  if (!match) return null;
  const occurredAt = new Date(match[1]!);
  if (
    Number.isNaN(occurredAt.getTime()) ||
    occurredAt.toISOString() !== match[1]
  )
    return null;
  const id = BigInt(match[2]!);
  return id <= MAX_BIGINT_ID ? { occurredAt, id } : null;
}

export const timeIdCursorSchema = z
  .string()
  .max(64)
  .regex(CURSOR)
  .refine((value) => decodeTimeIdCursor(value) !== null, {
    message: 'invalid_cursor',
  })
  .meta({
    description: 'Opaque `nextCursor` from the previous page.',
    example: '2026-11-16T08:00:00.000Z_42',
  });

const UUID_CURSOR =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export interface TimeUuidCursor {
  readonly at: Date;
  readonly id: string;
}

export function encodeTimeUuidCursor({ at, id }: TimeUuidCursor): string {
  return `${at.toISOString()}_${id}`;
}

export function decodeTimeUuidCursor(value: string): TimeUuidCursor | null {
  const match = UUID_CURSOR.exec(value);
  if (!match) return null;
  const at = new Date(match[1]!);
  return Number.isNaN(at.getTime()) ||
    at.getUTCFullYear() === 0 ||
    at.toISOString() !== match[1]
    ? null
    : { at, id: match[2]! };
}

export const timeUuidCursorSchema = z
  .string()
  .max(64)
  .regex(UUID_CURSOR)
  .refine((value) => decodeTimeUuidCursor(value) !== null, {
    message: 'invalid_cursor',
  })
  .meta({ description: 'Opaque `nextCursor` from the previous page.' });
