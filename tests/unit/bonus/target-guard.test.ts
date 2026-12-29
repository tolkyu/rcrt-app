import { describe, expect, it } from 'vitest';
import { assertMayChangeBonusTarget } from '@/server/services/bonus';
import { contextFor, GAMBLING, roleContext } from '../authz/fixtures';

const position = { target: { type: 'POSITION' }, amountMinor: 'x' };

describe('position target guard before the body [D302]', () => {
  it.each(['RECRUITER', 'TEAM_LEAD', 'HR'] as const)(
    'refuses a %s with a broken body',
    (role) => {
      expect(() =>
        assertMayChangeBonusTarget(roleContext(role), position),
      ).toThrow(expect.objectContaining({ status: 403 }));
    },
  );

  it('asks an Admin with a second role for the second factor', () => {
    const auth = contextFor(
      [
        { role: 'ADMIN', verticalId: null },
        { role: 'HEAD_RECRUITER', verticalId: GAMBLING },
      ],
      'aal1',
    );
    expect(() => assertMayChangeBonusTarget(auth, position)).toThrow(
      expect.objectContaining({ code: 'MFA_REQUIRED' }),
    );
  });

  it.each([
    ['an Admin', roleContext('ADMIN'), position],
    [
      'a Head Recruiter, who may request',
      roleContext('HEAD_RECRUITER'),
      position,
    ],
    [
      'a vacancy target',
      roleContext('HEAD_RECRUITER'),
      { target: { type: 'VACANCY' } },
    ],
    ['a body without a target', roleContext('HEAD_RECRUITER'), 'text'],
  ])('leaves %s to the next check', (_name, auth, body) => {
    expect(() => assertMayChangeBonusTarget(auth, body)).not.toThrow();
  });
});
