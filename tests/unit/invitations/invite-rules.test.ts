import { describe, expect, it } from 'vitest';
import { revokedByRemovingRoles } from '@/lib/invite-rules';

const right = {
  pendingCount: 5,
  pairs: [
    { role: 'RECRUITER', vertical: { id: 'g' }, pendingCount: 3 },
    { role: 'HR', vertical: { id: 'c' }, pendingCount: 2 },
  ],
};
const headRecruiter = { role: 'HEAD_RECRUITER', verticalId: 'g' };
const headHr = { role: 'HEAD_HR', verticalId: 'c' };

describe('revokedByRemovingRoles: the count shown before a role change [D210]', () => {
  it.each([
    ['both head roles stay', [headRecruiter, headHr], 0],
    ['the HR head role goes', [headRecruiter], 2],
    ['the recruiter head role goes', [headHr], 3],
    ['no head role stays', [], 5],
    [
      'the head moves to another vertical',
      [{ role: 'HEAD_RECRUITER', verticalId: 'c' }],
      5,
    ],
    [
      'ADMIN is added',
      [headRecruiter, headHr, { role: 'ADMIN', verticalId: null }],
      5,
    ],
    [
      'FINANCE is added',
      [headRecruiter, headHr, { role: 'FINANCE', verticalId: null }],
      5,
    ],
  ])('%s', (_case, remaining, expected) => {
    expect(revokedByRemovingRoles(right, remaining)).toBe(expected);
  });
});
