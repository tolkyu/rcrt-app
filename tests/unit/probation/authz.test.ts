import { describe, expect, it } from 'vitest';
import { requirePermission } from '@/server/authz/can';
import { UnauthenticatedError } from '@/server/http/errors';
import { roleContext } from '../authz/fixtures';

const adminOnly = [
  'probation.fail.after_end',
  'probation.correct',
  'probation.undo',
] as const;

describe('Admin-only probation codes need two-factor sign-in [D282, D283, MFA-02]', () => {
  it.each(adminOnly)('%s: aal2 passes, aal1 asks for MFA', (permission) => {
    expect(() =>
      requirePermission(roleContext('ADMIN'), permission),
    ).not.toThrow();
    expect(() =>
      requirePermission(roleContext('ADMIN', 'aal1'), permission),
    ).toThrow(new UnauthenticatedError('MFA_REQUIRED'));
  });
});
