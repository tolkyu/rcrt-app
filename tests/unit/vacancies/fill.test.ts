import { describe, expect, it } from 'vitest';
import {
  allPlacesTaken,
  fillsVacancy,
} from '../../../server/domain/vacancy-status/transitions';

const counters = [
  { stage: 'PROBATION', count: 1 },
  { stage: 'PROBATION_PASSED', count: 1 },
  { stage: 'PROBATION_FAILED', count: 5 },
  { stage: 'OFFER', count: 5 },
] as const;

describe('a vacancy fills when people on and past probation take its places [D285]', () => {
  it.each([
    ['OPEN', 1, true],
    ['OPEN', 2, true],
    ['OPEN', 3, false],
    ['ON_HOLD', 2, true],
    ['FILLED', 2, false],
    ['CANCELLED', 2, false],
    ['DRAFT', 2, false],
  ] as const)('%s with %i places: %s', (status, headcount, expected) => {
    expect(fillsVacancy({ status, headcount }, counters)).toBe(expected);
  });
});

describe('a reopen needs a free place [D290]', () => {
  it.each([
    [1, true],
    [2, true],
    [3, false],
  ])('%i places: taken %s', (headcount, expected) => {
    expect(allPlacesTaken(headcount, counters)).toBe(expected);
  });
});
