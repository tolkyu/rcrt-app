import { describe, expect, it } from 'vitest';
import { hasAnyGrant, requirePermission } from '@/server/authz/can';
import { countingAuthFromRolesGranting } from '@/server/authz/context';
import { NotFoundError, UnauthenticatedError } from '@/server/http/errors';
import { contextFor, GAMBLING, roleContext } from './fixtures';

const KPI = 'dashboard.kpi.read';

describe('KPI row grant [D311, VIS-03]', () => {
  it.each(['ADMIN', 'HEAD_RECRUITER', 'RECRUITER', 'HEAD_HR', 'HR'] as const)(
    'allows %s',
    (role) => {
      expect(() => requirePermission(roleContext(role), KPI)).not.toThrow();
    },
  );

  it.each(['TEAM_LEAD', 'FINANCE'] as const)('answers 404 to %s', (role) => {
    expect(() => requirePermission(roleContext(role), KPI)).toThrow(
      NotFoundError,
    );
  });

  it('asks an Admin without a second factor for it', () => {
    expect(() => requirePermission(roleContext('ADMIN', 'aal1'), KPI)).toThrow(
      UnauthenticatedError,
    );
  });

  it('drops every Team Lead grant from the scopes that are counted', () => {
    const mixed = contextFor([
      { role: 'RECRUITER', verticalId: GAMBLING },
      { role: 'TEAM_LEAD', verticalId: GAMBLING },
    ]);
    const counted = countingAuthFromRolesGranting(mixed, KPI);
    expect(counted.grants).toEqual(roleContext('RECRUITER').grants);
    expect(hasAnyGrant(counted, 'application.tl_decision')).toBe(false);
  });

  it('leaves nothing to count for a Team Lead alone', () => {
    expect(
      countingAuthFromRolesGranting(roleContext('TEAM_LEAD'), KPI).grants.size,
    ).toBe(0);
  });
});
