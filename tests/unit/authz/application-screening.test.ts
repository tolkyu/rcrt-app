import { describe, expect, it } from 'vitest';
import { readsScreening } from '@/server/authz/application-screening';
import { buildAuthContext } from '@/server/authz/context';
import type { UserId } from '@/server/authz/types';

const VERTICAL = '00000000-0000-4000-8000-000000000001';
const as = (role: string, verticalId: string | null = VERTICAL) =>
  buildAuthContext({
    userId: '00000000-0000-4000-8000-0000000000aa' as UserId,
    roles: [{ role, verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });

describe('who may read screening notes and the Team Lead summary [ADR-024 §7, Q5]', () => {
  it.each([
    ['ADMIN', null],
    ['HEAD_RECRUITER', VERTICAL],
    ['RECRUITER', VERTICAL],
    ['TEAM_LEAD', VERTICAL],
  ])('%s reads them at any stage', (role, verticalId) => {
    const ctx = as(role, verticalId);
    expect(readsScreening(ctx)).toBe(true);
    expect(readsScreening(ctx, 1)).toBe(true);
    expect(readsScreening(ctx, 3)).toBe(true);
  });

  it.each(['HEAD_HR', 'HR'])(
    '%s reads them only once the application reached POLYGRAPH',
    (role) => {
      const ctx = as(role);
      expect(readsScreening(ctx, 3)).toBe(false);
      expect(readsScreening(ctx, 4)).toBe(false);
      expect(readsScreening(ctx, 5)).toBe(true);
      expect(readsScreening(ctx, 8)).toBe(true);
    },
  );

  it('Finance and a user without roles never read them', () => {
    expect(readsScreening(as('FINANCE', null), 8)).toBe(false);
    expect(readsScreening(as('FINANCE', null))).toBe(false);
    expect(
      readsScreening(
        buildAuthContext({
          userId: '00000000-0000-4000-8000-0000000000bb' as UserId,
          roles: [],
          aal: 'aal2',
          timezone: 'Europe/Kyiv',
        }),
        8,
      ),
    ).toBe(false);
  });
});
