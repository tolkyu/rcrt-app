import { describe, expect, it } from 'vitest';
import {
  planVacancyDelete,
  VACANCY_DELETED_REASON,
  type LockedApplication,
  type SubmittedDecision,
} from '@/server/domain/vacancy-delete/plan';

const app = (
  id: string,
  overrides: Partial<LockedApplication> = {},
): LockedApplication => ({
  id,
  version: 1,
  stage: 'NEW',
  decidable: true,
  ...overrides,
});
const pool = (id: string, expectedVersion = 1): SubmittedDecision => ({
  applicationId: id,
  expectedVersion,
  decision: { action: 'POOL' },
});

describe('planVacancyDelete [STORY-ARCH-03-1, D152]', () => {
  it('plans a pool closing with the system reason for every decided application', () => {
    expect(
      planVacancyDelete([app('a'), app('b')], [pool('a'), pool('b')]),
    ).toEqual({
      refusal: null,
      closes: [
        {
          applicationId: 'a',
          storedVersion: 1,
          expectedVersion: 1,
          reasonCode: VACANCY_DELETED_REASON,
          comment: undefined,
        },
        {
          applicationId: 'b',
          storedVersion: 1,
          expectedVersion: 1,
          reasonCode: VACANCY_DELETED_REASON,
          comment: undefined,
        },
      ],
    });
  });

  it('carries the reason and the comment of a reject decision', () => {
    const plan = planVacancyDelete(
      [app('a')],
      [
        {
          applicationId: 'a',
          expectedVersion: 1,
          decision: { action: 'REJECT', reasonCode: 'OTHER', comment: 'Так' },
        },
      ],
    );
    expect(plan).toMatchObject({
      refusal: null,
      closes: [{ reasonCode: 'OTHER', comment: 'Так' }],
    });
  });

  it('sends applications nobody may decide to the pool with their stored version, without a decision', () => {
    const plan = planVacancyDelete(
      [app('a'), app('hidden', { decidable: false, version: 4 })],
      [pool('a')],
    );
    expect(plan).toMatchObject({
      refusal: null,
      closes: [
        { applicationId: 'a', reasonCode: VACANCY_DELETED_REASON },
        {
          applicationId: 'hidden',
          storedVersion: 4,
          expectedVersion: 4,
          reasonCode: VACANCY_DELETED_REASON,
        },
      ],
    });
  });

  it('plans nothing and refuses nothing for a vacancy without applications', () => {
    expect(planVacancyDelete([], [])).toEqual({ refusal: null, closes: [] });
  });

  it.each(['IN_WORK', 'POLYGRAPH', 'PROBATION'] as const)(
    'refuses with VACANCY_HAS_ACTIVE_APPLICATIONS when one application is at %s, before any stale check',
    (stage) => {
      expect(planVacancyDelete([app('a'), app('b', { stage })], [])).toEqual({
        refusal: 'VACANCY_HAS_ACTIVE_APPLICATIONS',
      });
    },
  );

  it.each([
    ['a missing decision', [app('a'), app('b')], [pool('a')]],
    ['an unknown application', [app('a')], [pool('a'), pool('x')]],
    ['a stale version', [app('a', { version: 3 })], [pool('a', 2)]],
    [
      'a decision for an application nobody may decide',
      [app('a'), app('b', { decidable: false })],
      [pool('a'), pool('b')],
    ],
    ['a repeated application', [app('a')], [pool('a'), pool('a')]],
  ])('refuses with STALE_STATE for %s', (_name, applications, submitted) => {
    expect(planVacancyDelete(applications, submitted)).toEqual({
      refusal: 'STALE_STATE',
    });
  });
});
