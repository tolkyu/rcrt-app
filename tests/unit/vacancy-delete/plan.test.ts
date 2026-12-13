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
  visible: true,
  decidable: true,
  ...overrides,
});
const readOnly = (id: string, overrides: Partial<LockedApplication> = {}) =>
  app(id, { decidable: false, ...overrides });
const hidden = (id: string, overrides: Partial<LockedApplication> = {}) =>
  app(id, { visible: false, decidable: false, ...overrides });
const pool = (id: string, expectedVersion = 1): SubmittedDecision => ({
  applicationId: id,
  expectedVersion,
  decision: { action: 'POOL' },
});
const listed = (applicationId: string, expectedVersion = 1) => ({
  applicationId,
  expectedVersion,
});
const sent = (
  applications: readonly SubmittedDecision[],
  readOnlyApplications: readonly ReturnType<typeof listed>[] = [],
) => ({ applications, readOnlyApplications });

describe('planVacancyDelete [STORY-ARCH-03-1, D152]', () => {
  it('plans a pool closing with the system reason for every decided application', () => {
    expect(
      planVacancyDelete([app('a'), app('b')], sent([pool('a'), pool('b')])),
    ).toEqual({
      refusal: null,
      closes: ['a', 'b'].map((applicationId) => ({
        applicationId,
        storedVersion: 1,
        reasonCode: VACANCY_DELETED_REASON,
        comment: undefined,
      })),
    });
  });

  it('carries the reason and the comment of a reject decision', () => {
    const plan = planVacancyDelete(
      [app('a')],
      sent([
        {
          applicationId: 'a',
          expectedVersion: 1,
          decision: { action: 'REJECT', reasonCode: 'OTHER', comment: 'Так' },
        },
      ]),
    );
    expect(plan).toMatchObject({
      refusal: null,
      closes: [{ reasonCode: 'OTHER', comment: 'Так' }],
    });
  });

  it('sends the read-only and the hidden applications to the pool with their stored versions', () => {
    const plan = planVacancyDelete(
      [app('a'), readOnly('b', { version: 3 }), hidden('c', { version: 4 })],
      sent([pool('a')], [listed('b', 3)]),
    );
    expect(plan).toMatchObject({
      refusal: null,
      closes: [
        { applicationId: 'a', reasonCode: VACANCY_DELETED_REASON },
        {
          applicationId: 'b',
          storedVersion: 3,
          reasonCode: VACANCY_DELETED_REASON,
        },
        {
          applicationId: 'c',
          storedVersion: 4,
          reasonCode: VACANCY_DELETED_REASON,
        },
      ],
    });
  });

  it.each([
    ['appeared', [hidden('h')]],
    ['changed', [hidden('h', { version: 9 })]],
    ['disappeared', []],
  ])(
    'never refuses because a hidden application %s',
    (_change, applications) => {
      expect(
        planVacancyDelete([app('a'), ...applications], sent([pool('a')]))
          .refusal,
      ).toBeNull();
    },
  );

  it('plans nothing and refuses nothing for a vacancy without applications', () => {
    expect(planVacancyDelete([], sent([]))).toEqual({
      refusal: null,
      closes: [],
    });
  });

  it.each(['IN_WORK', 'POLYGRAPH', 'PROBATION'] as const)(
    'refuses with VACANCY_HAS_ACTIVE_APPLICATIONS when one application is at %s, before any stale check',
    (stage) => {
      expect(
        planVacancyDelete([app('a'), app('b', { stage })], sent([])),
      ).toEqual({ refusal: 'VACANCY_HAS_ACTIVE_APPLICATIONS' });
    },
  );

  it.each([
    ['a missing decision', [app('a'), app('b')], sent([pool('a')])],
    ['an unknown application', [app('a')], sent([pool('a'), pool('x')])],
    ['a stale version', [app('a', { version: 3 })], sent([pool('a', 2)])],
    [
      'a decision for an application the caller may not decide',
      [app('a'), readOnly('b')],
      sent([pool('a'), pool('b')]),
    ],
    [
      'a read-only application that appeared after the preview',
      [app('a'), readOnly('b')],
      sent([pool('a')]),
    ],
    [
      'a read-only application that changed after the preview',
      [readOnly('b', { version: 2 })],
      sent([], [listed('b', 1)]),
    ],
    [
      'a read-only application that closed after the preview',
      [],
      sent([], [listed('b')]),
    ],
    [
      'a hidden application echoed as listed',
      [hidden('h')],
      sent([], [listed('h')]),
    ],
    ['a repeated application', [app('a')], sent([pool('a'), pool('a')])],
  ])('refuses with STALE_STATE for %s', (_name, applications, submitted) => {
    expect(planVacancyDelete(applications, submitted)).toEqual({
      refusal: 'STALE_STATE',
    });
  });
});
