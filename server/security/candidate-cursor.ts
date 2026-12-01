import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';
import type { CandidateCursor } from '../../lib/schemas/candidate';

const LABEL = 'hiring:candidate-cursor:v1';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const BODY_BYTES = 24;
const TOKEN_BYTES = NONCE_BYTES + BODY_BYTES + TAG_BYTES;
// PostgreSQL timestamptz bound the API accepts: 0001-01-01 to 9999-12-31 UTC.
const MIN_TIME = -62_135_596_800_000;
const MAX_TIME = 253_402_300_799_999;

/** Domain-separated key: the rate-limit secret itself never encrypts anything but this cursor. */
const cursorKey = (secret: string) =>
  createHmac('sha256', secret).update(LABEL).digest();

/** The position leaks the real `last_activity_at` of a row the caller may not read, so it is sealed (AES-256-GCM) instead of encoded. */
export function sealCandidateCursor(
  cursor: CandidateCursor,
  secret: string,
): string {
  const body = Buffer.alloc(BODY_BYTES);
  body.writeBigInt64BE(BigInt(cursor.lastActivityAt.getTime()), 0);
  Buffer.from(cursor.id.replaceAll('-', ''), 'hex').copy(body, 8);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', cursorKey(secret), nonce);
  cipher.setAAD(Buffer.from(LABEL));
  const sealed = Buffer.concat([cipher.update(body), cipher.final()]);
  return Buffer.concat([nonce, sealed, cipher.getAuthTag()]).toString(
    'base64url',
  );
}

/** `null` for anything `sealCandidateCursor` did not produce under this secret, or a time PostgreSQL would refuse. */
export function openCandidateCursor(
  token: string,
  secret: string,
): CandidateCursor | null {
  const raw = Buffer.from(token, 'base64url');
  if (raw.length !== TOKEN_BYTES || raw.toString('base64url') !== token)
    return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      cursorKey(secret),
      raw.subarray(0, NONCE_BYTES),
    );
    decipher.setAAD(Buffer.from(LABEL));
    decipher.setAuthTag(raw.subarray(TOKEN_BYTES - TAG_BYTES));
    const body = Buffer.concat([
      decipher.update(raw.subarray(NONCE_BYTES, TOKEN_BYTES - TAG_BYTES)),
      decipher.final(),
    ]);
    const time = Number(body.readBigInt64BE(0));
    if (!Number.isSafeInteger(time) || time < MIN_TIME || time > MAX_TIME)
      return null;
    const hex = body.subarray(8).toString('hex');
    return {
      lastActivityAt: new Date(time),
      id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
    };
  } catch {
    return null;
  }
}
