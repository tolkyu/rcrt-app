import 'server-only';
import { createHash, createHmac } from 'node:crypto';

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, member]) => member !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, member]) => [key, canonical(member)]),
    );
  return value;
}

export const requestHash = (body: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(canonical(body)))
    .digest('hex');

const KEYED_HASH_LABEL = 'idempotency-request';

export const keyedRequestHash = (body: unknown, secret: string): string =>
  createHmac(
    'sha256',
    createHmac('sha256', secret).update(KEYED_HASH_LABEL).digest(),
  )
    .update(JSON.stringify(canonical(body)))
    .digest('hex');
