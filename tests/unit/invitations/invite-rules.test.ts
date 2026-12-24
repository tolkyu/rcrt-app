import { describe, expect, it } from 'vitest';
import { revokedByRemovingRoles } from '@/lib/invite-rules';

const recruiter = { role: 'RECRUITER', verticalId: 'g' };
const hr = { role: 'HR', verticalId: 'c' };
const right = {
  pendingRoles: [[recruiter], [recruiter], [hr], [recruiter, hr]],
};
const headRecruiter = { role: 'HEAD_RECRUITER', verticalId: 'g' };
const headHr = { role: 'HEAD_HR', verticalId: 'c' };

describe('revokedByRemovingRoles: the count shown before a role change [D210]', () => {
  it.each([
    ['both head roles stay', [headRecruiter, headHr], 0],
    ['the HR head role goes', [headRecruiter], 2],
    ['the recruiter head role goes', [headHr], 3],
    ['both removed: one invitation over two pairs counts once', [], 4],
    [
      'the head moves to another vertical',
      [{ role: 'HEAD_RECRUITER', verticalId: 'c' }],
      4,
    ],
    [
      'ADMIN is added',
      [headRecruiter, headHr, { role: 'ADMIN', verticalId: null }],
      4,
    ],
    [
      'FINANCE is added',
      [headRecruiter, headHr, { role: 'FINANCE', verticalId: null }],
      4,
    ],
  ])('%s', (_case, remaining, expected) => {
    expect(revokedByRemovingRoles(right, remaining)).toBe(expected);
  });
});
