import { describe, expect, it } from 'vitest';
import { bonusPartFilters } from '@/lib/bonus-part-filters';
import { landingPath, visibleNavItems } from '@/lib/nav';
import { roleContext } from '../authz/fixtures';
const id = '11111111-1111-4111-8111-111111111111';
describe('bonus URL filters [BONUS-14]', () => {
  it('defaults to nearest date and unpaid states', () => {
    expect(bonusPartFilters(new URLSearchParams(), false)).toEqual({
      sort: 'date',
    });
  });
  it.each([true, false])('validates URL values with ownOnly=%s', (ownOnly) => {
    expect(
      bonusPartFilters(
        new URLSearchParams(
          'state=x&sort=x&positionId=bad&payoutMonth=2026-13',
        ),
        ownOnly,
      ),
    ).toEqual({ sort: 'date' });
  });
  it('preserves allowed filters and strips recipient, vertical and sort for own-only viewers', () => {
    const params = new URLSearchParams({
      state: 'PAID',
      positionId: id,
      recipientId: id,
      verticalId: id,
      sort: 'recipient',
      payoutMonth: '2026-12',
      cursor: 'stale',
    });
    expect(bonusPartFilters(params, true)).toEqual({
      state: 'PAID',
      positionId: id,
      payoutMonth: '2026-12',
      sort: 'date',
    });
    expect(bonusPartFilters(params, false)).toEqual({
      state: 'PAID',
      positionId: id,
      recipientId: id,
      verticalId: id,
      payoutMonth: '2026-12',
      sort: 'recipient',
    });
  });
});
describe('bonus navigation', () => {
  it('gives Finance exactly Statistics and Profile and lands in bonuses', () => {
    const permissions = new Set(roleContext('FINANCE', 'aal2').grants.keys());
    const items = visibleNavItems(permissions);
    expect(items.map((item) => item.id)).toEqual(['statistics', 'profile']);
    expect(landingPath(items, permissions)).toBe('/statistics/bonuses');
  });
  it.each(['TEAM_LEAD', 'HR', 'HEAD_HR'] as const)(
    'hides statistics from %s',
    (role) => {
      expect(
        visibleNavItems(new Set(roleContext(role, 'aal1').grants.keys())).map(
          (item) => item.id,
        ),
      ).not.toContain('statistics');
    },
  );
});
