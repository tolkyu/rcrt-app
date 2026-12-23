import { describe, expect, it } from 'vitest';
import { VACANCY_DELETE_ACTIVE_MAX } from '@/lib/schemas/vacancy-delete';
import {
  planVacancyDelete,
  stageDeltas,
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
      moves: [],
      closes: ['a', 'b'].map((applicationId) => ({
        applicationId,
        storedVersion: 1,
        fromStage: 'NEW',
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
      moves: [],
    });
  });

  it('plans a mix of move, reject and pool and keeps read-only and hidden rows in the pool [D194 Q10, D196]', () => {
    const plan = planVacancyDelete(
      [
        app('a', { stage: 'IN_WORK', version: 2 }),
        app('b'),
        app('c', { stage: 'IN_WORK' }),
        readOnly('d'),
        hidden('e', { stage: 'IN_WORK' }),
      ],
      sent(
        [
          {
            applicationId: 'a',
            expectedVersion: 2,
            decision: { action: 'MOVE', targetVacancyId: 't' },
          },
          {
            applicationId: 'b',
            expectedVersion: 1,
            decision: { action: 'REJECT', reasonCode: 'X' },
          },
          pool('c'),
        ],
        [listed('d')],
      ),
    );
    expect(plan).toMatchObject({
      refusal: null,
      moves: [
        { applicationId: 'a', fromStage: 'IN_WORK', targetVacancyId: 't' },
      ],
      closes: [
        { applicationId: 'b', fromStage: 'NEW', reasonCode: 'X' },
        { applicationId: 'c', fromStage: 'IN_WORK' },
        { applicationId: 'd', reasonCode: VACANCY_DELETED_REASON },
        { applicationId: 'e', fromStage: 'IN_WORK' },
      ],
    });
  });

  it(`refuses above ${VACANCY_DELETE_ACTIVE_MAX} active applications and accepts exactly that many`, () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => hidden(`h${index}`));
    expect(
      planVacancyDelete(many(VACANCY_DELETE_ACTIVE_MAX), sent([])).refusal,
    ).toBeNull();
    expect(
      planVacancyDelete(many(VACANCY_DELETE_ACTIVE_MAX + 1), sent([])),
    ).toEqual({ refusal: 'VACANCY_DELETE_TOO_MANY' });
  });

  it.each(['SUBMITTED_TO_TL', 'POLYGRAPH', 'PROBATION'] as const)(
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

describe('stageDeltas [ADR-024 §19.3]', () => {
  it('sums closes and moves per vacancy, vacancies in id order, stages in pipeline order', () => {
    expect(
      stageDeltas('m', {
        closes: [{ fromStage: 'IN_WORK' }, { fromStage: 'NEW' }],
        moves: [
          { fromStage: 'IN_WORK', targetVacancyId: 'z' },
          { fromStage: 'NEW', targetVacancyId: 'a' },
          { fromStage: 'NEW', targetVacancyId: 'z' },
        ],
      }),
    ).toEqual([
      { vacancyId: 'a', deltas: [{ stage: 'NEW', delta: 1 }] },
      {
        vacancyId: 'm',
        deltas: [
          { stage: 'NEW', delta: -3 },
          { stage: 'IN_WORK', delta: -2 },
          { stage: 'REJECTED', delta: 2 },
        ],
      },
      {
        vacancyId: 'z',
        deltas: [
          { stage: 'NEW', delta: 1 },
          { stage: 'IN_WORK', delta: 1 },
        ],
      },
    ]);
  });

  it('is empty when nothing is closed or moved', () => {
    expect(stageDeltas('m', { closes: [], moves: [] })).toEqual([]);
  });
});
