import { describe, expect, it } from 'vitest';
import { coversCloneVertical } from '../../lib/vacancy-clone-gate';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import { authorVerticalIds } from '../../server/authz/vacancy-author';

const V1 = '11111111-1111-4111-8111-111111111111';
const V2 = '22222222-2222-4222-8222-222222222222';
const V3 = '33333333-3333-4333-8333-333333333333';

const contextOf = (
  roles: readonly { role: string; verticalId: string | null }[],
  aal: 'aal1' | 'aal2' = 'aal2',
) =>
  buildAuthContext({
    userId: '99999999-9999-4999-8999-999999999999' as UserId,
    roles,
    aal,
    timezone: 'Europe/Kyiv',
  });

describe('clone action gate by vertical [STORY-VAC-05-1, D154]', () => {
  it('a Recruiter in one vertical and a Team Lead in another may clone only in the first', () => {
    const verticals = authorVerticalIds(
      contextOf([
        { role: 'RECRUITER', verticalId: V1 },
        { role: 'TEAM_LEAD', verticalId: V2 },
      ]),
    );
    expect(verticals).toEqual([V1]);
    expect(coversCloneVertical(verticals, V1)).toBe(true);
    expect(coversCloneVertical(verticals, V2)).toBe(false);
    expect(coversCloneVertical(verticals, V3)).toBe(false);
  });

  it('a Head Recruiter and a Recruiter in two verticals may clone in both', () => {
    const verticals = authorVerticalIds(
      contextOf([
        { role: 'HEAD_RECRUITER', verticalId: V1 },
        { role: 'RECRUITER', verticalId: V2 },
      ]),
    );
    expect(coversCloneVertical(verticals, V1)).toBe(true);
    expect(coversCloneVertical(verticals, V2)).toBe(true);
    expect(coversCloneVertical(verticals, V3)).toBe(false);
  });

  it('Admin at aal2 covers every vertical, HR roles and a Team Lead none', () => {
    expect(
      authorVerticalIds(contextOf([{ role: 'ADMIN', verticalId: null }])),
    ).toBe('ALL');
    for (const role of ['HR', 'HEAD_HR', 'TEAM_LEAD'])
      expect(
        coversCloneVertical(
          authorVerticalIds(contextOf([{ role, verticalId: V1 }])),
          V1,
        ),
      ).toBe(false);
  });
});
