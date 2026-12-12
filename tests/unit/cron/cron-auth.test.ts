import { describe, expect, it } from 'vitest';
import { isCronAuthorized } from '../../../server/security/cron-auth';

const SECRET = 'a'.repeat(32);

describe('cron bearer check [ADR-004, DG-04]', () => {
  it('accepts the exact secret', () => {
    expect(isCronAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it('accepts a secret with surrounding whitespace in the environment value', () => {
    expect(isCronAuthorized(`Bearer ${SECRET}`, ` ${SECRET}\n`)).toBe(true);
  });

  it.each([
    ['no header', null],
    ['an empty header', ''],
    ['another scheme', `Basic ${SECRET}`],
    ['a lower-case scheme', `bearer ${SECRET}`],
    ['no token', 'Bearer '],
    ['a wrong token', `Bearer ${'b'.repeat(32)}`],
    ['a prefix of the token', `Bearer ${SECRET.slice(0, 31)}`],
    ['the token with a suffix', `Bearer ${SECRET}x`],
    ['the bare token', SECRET],
  ])('refuses %s', (_name, header) => {
    expect(isCronAuthorized(header, SECRET)).toBe(false);
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['blank', '   '],
    ['shorter than 32 characters', 'short'],
  ])('refuses every header when the secret is %s', (_name, secret) => {
    expect(isCronAuthorized('Bearer short', secret)).toBe(false);
    expect(isCronAuthorized('Bearer ', secret)).toBe(false);
    expect(isCronAuthorized(`Bearer ${SECRET}`, secret)).toBe(false);
  });
});
