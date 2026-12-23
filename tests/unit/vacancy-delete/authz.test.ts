import { describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { buildAuthContext } from '@/server/authz/context';
import type { UserId, VerticalId } from '@/server/authz/types';
import {
  isDraftLike,
  mayDeleteVacancy,
  stageOfRank,
  type DeletableVacancy,
} from '@/server/authz/vacancy-delete';
import * as schema from '@/server/db/schema';
import { hasApplicationPastInWork } from '@/server/repositories/vacancy-delete';

const vertical = 'v1' as VerticalId;
const me = 'u1' as UserId;
const auth = (role: 'RECRUITER' | 'HEAD_RECRUITER' | 'TEAM_LEAD' | 'HR') =>
  buildAuthContext({
    userId: me,
    roles: [{ role, verticalId: vertical }],
    aal: 'aal1',
    timezone: 'Europe/Kyiv',
  });
const vacancy = (
  overrides: Partial<DeletableVacancy> = {},
): DeletableVacancy => ({
  id: 'x',
  verticalId: vertical,
  status: 'OPEN',
  createdBy: me,
  teamLeadId: null,
  recruiterInitiated: true,
  openedAt: new Date('2026-11-01T00:00:00Z'),
  ...overrides,
});

describe('vacancy delete authorization [D13, D65, authz-matrix ownN]', () => {
  it('checks retained historical max rank in the authoritative database predicate', async () => {
    const queries: string[] = [];
    const db = drizzle.mock({
      schema,
      logger: {
        logQuery(query) {
          queries.push(query);
          throw new Error('stop before database execution');
        },
      },
    });
    await expect(
      hasApplicationPastInWork(db, '10000000-0000-4000-8000-000000000001'),
    ).rejects.toThrow();
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('"deleted_at" is null');
    expect(queries[0]).toContain('"max_stage_reached" >');
  });

  it('maps a stored stage rank to its stage', () => {
    expect([null, 1, 2, 7, 8, 99].map(stageOfRank)).toEqual([
      null,
      'NEW',
      'IN_WORK',
      'PROBATION',
      'PROBATION_PASSED',
      null,
    ]);
  });

  it('treats a draft and a cancelled never-opened vacancy as draft-like', () => {
    expect(isDraftLike({ status: 'DRAFT', openedAt: null })).toBe(true);
    expect(isDraftLike({ status: 'CANCELLED', openedAt: null })).toBe(true);
    expect(isDraftLike({ status: 'CANCELLED', openedAt: new Date() })).toBe(
      false,
    );
    expect(isDraftLike({ status: 'OPEN', openedAt: new Date() })).toBe(false);
  });

  it('lets a Head Recruiter delete in the vertical whatever the stages are', () => {
    expect(
      mayDeleteVacancy(
        auth('HEAD_RECRUITER'),
        vacancy({ createdBy: 'other', recruiterInitiated: false }),
        5,
      ),
    ).toBe(true);
  });

  it.each([null, 1])(
    'lets a Recruiter delete his own recruiter-initiated vacancy while no application passed NEW (rank %s)',
    (rank) => {
      expect(mayDeleteVacancy(auth('RECRUITER'), vacancy(), rank)).toBe(true);
    },
  );

  it.each([
    ['an application passed NEW', vacancy(), 2],
    ['he did not create it', vacancy({ createdBy: 'other' }), 1],
    [
      'it was not recruiter-initiated',
      vacancy({ recruiterInitiated: false }),
      1,
    ],
  ])('refuses a Recruiter when %s', (_name, row, rank) => {
    expect(mayDeleteVacancy(auth('RECRUITER'), row, rank)).toBe(false);
  });

  it.each(['TEAM_LEAD', 'HR'] as const)('refuses %s', (role) => {
    expect(mayDeleteVacancy(auth(role), vacancy(), null)).toBe(false);
  });
});
