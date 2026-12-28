import { describe, expect, it } from 'vitest';
import { APPLICATION_STAGES } from '@/lib/candidate-options';
import type { Stage, VacancyStatus } from '@/server/authz/types';
import {
  forceMoveRefusal,
  forceTargets,
  type ForceMoveFacts,
  type ForceRefusal,
} from '@/server/domain/pipeline/force-move';

const facts = (patch: Partial<ForceMoveFacts> = {}): ForceMoveFacts => ({
  stage: 'NEW',
  vacancyStatus: 'OPEN',
  vacancyDeleted: false,
  hasTeamLead: true,
  polygraphProven: true,
  ...patch,
});

type Cell = 'F' | 'IT' | 'PI';
const I: Cell = 'IT';
const F: Cell = 'F';
const P: Cell = 'PI';

const MATRIX: Record<Stage, readonly Cell[]> = {
  NEW: [I, I, F, F, F, F, P, I, I, I, I],
  IN_WORK: [I, I, I, F, F, F, P, I, I, I, I],
  SUBMITTED_TO_TL: [I, I, I, I, F, F, P, I, I, I, I],
  TL_INTERVIEW: [I, I, I, I, I, F, P, I, I, I, I],
  POLYGRAPH: [I, I, I, I, I, F, P, I, I, I, I],
  OFFER: [I, I, I, I, I, I, P, I, I, I, I],
  PROBATION: [P, P, P, P, P, P, P, P, P, P, P],
  PROBATION_PASSED: [I, I, I, I, I, I, P, I, I, I, I],
  REJECTED: [I, I, I, I, I, I, P, I, I, I, I],
  WITHDRAWN: [I, I, I, I, I, I, P, I, I, I, I],
  PROBATION_FAILED: [I, I, I, I, I, I, P, I, I, I, I],
};

const CODE: Record<Cell, ForceRefusal | null> = {
  F: null,
  IT: 'INVALID_TRANSITION',
  PI: 'PROBATION_IMMUTABLE',
};

describe('force move matrix (ADR-031 §1)', () => {
  it.each(
    APPLICATION_STAGES.flatMap((from) =>
      APPLICATION_STAGES.map((to, index) => ({
        from,
        to,
        code: CODE[MATRIX[from][index]!],
      })),
    ),
  )('$from to $to is $code', ({ from, to, code }) => {
    expect(forceMoveRefusal(facts({ stage: from }), to)).toBe(code);
  });
});

describe('force move vacancy and gate rules', () => {
  it.each<[VacancyStatus, ForceRefusal | null]>([
    ['OPEN', null],
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
    ['DRAFT', 'VACANCY_NOT_OPEN'],
  ])('vacancy %s', (vacancyStatus, code) => {
    expect(forceMoveRefusal(facts({ vacancyStatus }), 'POLYGRAPH')).toBe(code);
  });

  it('refuses a deleted vacancy', () => {
    expect(forceMoveRefusal(facts({ vacancyDeleted: true }), 'POLYGRAPH')).toBe(
      'VACANCY_NOT_OPEN',
    );
  });

  it.each<[Stage, Stage, ForceRefusal | null]>([
    ['NEW', 'SUBMITTED_TO_TL', 'VACANCY_HAS_NO_TEAM_LEAD'],
    ['IN_WORK', 'POLYGRAPH', 'VACANCY_HAS_NO_TEAM_LEAD'],
    ['SUBMITTED_TO_TL', 'POLYGRAPH', null],
    ['TL_INTERVIEW', 'OFFER', null],
  ])('without a Team Lead %s to %s', (stage, to, code) => {
    expect(forceMoveRefusal(facts({ stage, hasTeamLead: false }), to)).toBe(
      code,
    );
  });

  it.each<Stage>([
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
  ])('requires a proven polygraph from %s to OFFER', (stage) => {
    expect(
      forceMoveRefusal(facts({ stage, polygraphProven: false }), 'OFFER'),
    ).toBe('POLYGRAPH_MANDATORY');
  });

  it('lists the targets of a stage in order', () => {
    expect(forceTargets(facts())).toEqual([
      'SUBMITTED_TO_TL',
      'TL_INTERVIEW',
      'POLYGRAPH',
      'OFFER',
    ]);
    expect(forceTargets(facts({ polygraphProven: false }))).toEqual([
      'SUBMITTED_TO_TL',
      'TL_INTERVIEW',
      'POLYGRAPH',
    ]);
    expect(forceTargets(facts({ stage: 'OFFER' }))).toEqual([]);
    expect(forceTargets(facts({ vacancyStatus: 'ON_HOLD' }))).toEqual([]);
  });
});
