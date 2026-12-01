import { describe, expect, it } from 'vitest';
import { landingPath, mobileNav, NAV_ITEMS, visibleNavItems } from '@/lib/nav';
import type { RoleAssignment } from '@/server/authz/types';
import messages from '@/messages/uk.json';
import { contextFor, CRYPTO, GAMBLING, roleContext } from '../authz/fixtures';

const permissionsOf = (ctx: ReturnType<typeof contextFor>) =>
  new Set<string>(ctx.grants.keys());
const itemsFor = (ctx: ReturnType<typeof contextFor>) =>
  visibleNavItems(permissionsOf(ctx));
const withoutCandidates = NAV_ITEMS.filter((item) => item.id !== 'candidates');

const callers: readonly [string, ReturnType<typeof contextFor>, boolean][] = [
  ['Admin aal2', roleContext('ADMIN', 'aal2'), true],
  ['Admin aal1 (grants withheld)', roleContext('ADMIN', 'aal1'), false],
  ['Head Recruiter', roleContext('HEAD_RECRUITER', 'aal1'), true],
  ['Recruiter', roleContext('RECRUITER', 'aal1'), true],
  ['Head HR', roleContext('HEAD_HR', 'aal1'), true],
  ['HR', roleContext('HR', 'aal1'), true],
  ['Team Lead', roleContext('TEAM_LEAD', 'aal1'), true],
  ['Finance aal2', roleContext('FINANCE', 'aal2'), false],
  ['Finance aal1', roleContext('FINANCE', 'aal1'), false],
  [
    'Finance + Team Lead',
    contextFor(
      [
        { role: 'FINANCE', verticalId: null },
        { role: 'TEAM_LEAD', verticalId: GAMBLING },
      ] satisfies RoleAssignment[],
      'aal2',
    ),
    true,
  ],
  [
    'Recruiter Крипто + Head Recruiter Гемблінг',
    contextFor(
      [
        { role: 'RECRUITER', verticalId: CRYPTO },
        { role: 'HEAD_RECRUITER', verticalId: GAMBLING },
      ] satisfies RoleAssignment[],
      'aal1',
    ),
    true,
  ],
];

describe('«Кандидати» in the shell navigation [STORY-CAND-04-1]', () => {
  it('has the item only for callers who hold candidate.read, never for Finance', () => {
    for (const [name, ctx, sees] of callers)
      expect(
        itemsFor(ctx).some((item) => item.href === '/candidates'),
        name,
      ).toBe(sees);
  });

  it('keeps the landing page of every caller unchanged', () => {
    for (const [name, ctx] of callers)
      expect(landingPath(itemsFor(ctx)), name).toBe(
        landingPath(visibleNavItems(permissionsOf(ctx), withoutCandidates)),
      );
  });

  it('never needs more than 4 bottom-bar slots and never needs «Ще» yet', () => {
    for (const [name, ctx] of callers) {
      const nav = mobileNav(itemsFor(ctx));
      if (nav === null) continue;
      expect(nav.bar.length, name).toBeLessThanOrEqual(4);
      expect(nav.more, name).toEqual([]);
    }
  });

  it('puts «Кандидати» between «Вакансії» and «Профіль» with a Ukrainian label', () => {
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      'vacancies',
      'candidates',
      'profile',
      'settings',
    ]);
    expect(messages.nav.candidates).toBe('Кандидати');
  });

  it('takes a bottom-bar slot, so a later fifth section pushes the last one into «Ще»', () => {
    expect(NAV_ITEMS.find((item) => item.id === 'candidates')?.mobile).toBe(
      'bar',
    );
  });
});
