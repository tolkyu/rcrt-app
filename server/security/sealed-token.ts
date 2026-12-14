import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';

const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export const sealedTokenLength = (bodyBytes: number) =>
  Math.ceil(((NONCE_BYTES + bodyBytes + TAG_BYTES) * 4) / 3);

const tokenKey = (secret: string, label: string) =>
  createHmac('sha256', secret).update(label).digest();

const aadOf = (label: string, context: string) =>
  Buffer.from(context ? `${label}:${context}` : label);

export function seal(
  label: string,
  context: string,
  body: Buffer,
  secret: string,
): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(secret, label), nonce);
  cipher.setAAD(aadOf(label, context));
  const sealed = Buffer.concat([cipher.update(body), cipher.final()]);
  return Buffer.concat([nonce, sealed, cipher.getAuthTag()]).toString(
    'base64url',
  );
}

export function open(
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
      tokenKey(secret, label),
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
