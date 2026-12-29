import { describe, expect, it } from 'vitest';
import { can } from '@/server/authz/can';
import type { AuthContext } from '@/server/authz/context';
import type { VerticalRef } from '@/server/authz/types';
import { contextFor, CRYPTO, GAMBLING, roleContext } from './fixtures';

const own: VerticalRef = { type: 'vertical', id: GAMBLING };
const other: VerticalRef = { type: 'vertical', id: CRYPTO };
const otherHead = contextFor([{ role: 'HEAD_RECRUITER', verticalId: CRYPTO }]);

describe('position amounts on a vertical [BONUS-17, BONUS-20, D309]', () => {
  it.each<[string, AuthContext, boolean]>([
    ['Admin aal2', roleContext('ADMIN'), true],
    ['Head Recruiter', roleContext('HEAD_RECRUITER'), true],
    ['Head Recruiter of another vertical', otherHead, false],
    ['Recruiter', roleContext('RECRUITER'), false],
    ['Finance', roleContext('FINANCE'), false],
    ['HR', roleContext('HR'), false],
    ['Head HR', roleContext('HEAD_HR'), false],
    ['Team Lead', roleContext('TEAM_LEAD'), false],
  ])('read: %s = %s', (_who, ctx, allowed) => {
    expect(can(ctx, 'bonus.amount.read', own)).toBe(allowed);
  });

  it('request: only the Head Recruiter of the vertical', () => {
    const head = roleContext('HEAD_RECRUITER');
    expect(can(head, 'bonus.amount.request', own)).toBe(true);
    expect(can(head, 'bonus.amount.request', other)).toBe(false);
    for (const role of ['ADMIN', 'RECRUITER'] as const)
      expect(can(roleContext(role), 'bonus.amount.request', own)).toBe(false);
  });

  it('decide: only an Admin with aal2', () => {
    expect(can(roleContext('ADMIN'), 'bonus.amount.decide', own)).toBe(true);
    for (const ctx of [
      roleContext('ADMIN', 'aal1'),
      roleContext('HEAD_RECRUITER'),
    ])
      expect(can(ctx, 'bonus.amount.decide', own)).toBe(false);
  });
});
