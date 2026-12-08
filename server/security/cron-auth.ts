import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

export function isCronAuthorized(
  header: string | null,
  secret: string | undefined,
): boolean {
  const token = secret?.trim();
  if (!token || token.length < 32 || !header?.startsWith('Bearer ')) {
    return false;
  }
  return timingSafeEqual(digest(header.slice('Bearer '.length)), digest(token));
}
