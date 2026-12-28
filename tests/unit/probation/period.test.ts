import { describe, expect, it } from 'vitest';
import { fixedClock } from '../../../server/domain/clock';
import { fillsVacancy } from '../../../server/domain/vacancy-status/transitions';
import {
  failOutcome,
  ownPassFrom,
  passOutcome,
  plannedEndDate,
  probationProgress,
} from '../../../server/domain/probation/period';

const period = (startDate: string, days: number) => ({
  startDate,
  days,
  plannedEndDate: plannedEndDate(startDate, days),
});
const long = period('2027-03-01', 90);
const short = period('2027-10-01', 30);
const at = (instant: string) => fixedClock(new Date(instant));
const noon = (date: string) => at(`${date}T09:00:00Z`);

describe('planned end and own pass date [PROB-02, D185]', () => {
  it.each([
    [long, '2027-05-29', '2027-03-31'],
    [short, '2027-10-30', '2027-10-31'],
  ])('%j', (input, end, ownFrom) => {
    expect(input.plannedEndDate).toBe(end);
    expect(ownPassFrom(input)).toBe(ownFrom);
  });

  it('rejects a date that does not exist', () => {
    expect(() => plannedEndDate('2027-02-30', 30)).toThrow(RangeError);
  });
});

describe('progress, pass and fail by day [PROB-03, PROB-04, PROB-07..09]', () => {
  it.each([
    [long, '2027-03-01', 1, 89, 'RUNNING', true, '2027-03-01', false, 1],
    [long, '2027-03-30', 30, 60, 'RUNNING', true, '2027-03-30', false, 30],
    [long, '2027-03-31', 31, 59, 'RUNNING', false, '2027-03-31', false, 31],
    [long, '2027-05-29', 90, 0, 'LAST_DAY', false, '2027-05-29', false, 90],
    [long, '2027-05-30', 91, 0, 'OVERDUE', false, '2027-05-29', true, 90],
    [long, '2027-06-02', 94, 0, 'OVERDUE', false, '2027-05-29', true, 90],
    [short, '2027-10-01', 1, 29, 'RUNNING', true, '2027-10-01', false, 1],
    [short, '2027-10-30', 30, 0, 'LAST_DAY', true, '2027-10-30', false, 30],
    [short, '2027-10-31', 31, 0, 'OVERDUE', false, '2027-10-30', true, 30],
  ] as const)(
    '%j on %s',
    (
      input,
      today,
      day,
      daysLeft,
      phase,
      needsOverride,
      end,
      afterEnd,
      worked,
    ) => {
      const clock = noon(today);
      expect(probationProgress(input, clock)).toEqual({
        day,
        length: input.days,
        daysLeft,
        phase,
      });
      expect(passOutcome(input, clock)).toEqual({
        actualEndDate: end,
        early: end < input.plannedEndDate,
        needsOverride,
      });
      expect(failOutcome(input, clock)).toEqual({
        actualEndDate: end,
        afterEnd,
        daysWorked: worked,
      });
    },
  );

  it.each([
    ['Kyiv midnight before day 31', long, '2027-03-30T20:59:59Z', 30, true],
    ['Kyiv midnight of day 31', long, '2027-03-30T21:00:00Z', 31, false],
    ['before the summer time night', long, '2027-03-27T21:59:59Z', 27, true],
    ['summer time night', long, '2027-03-27T22:00:00Z', 28, true],
    ['day after the summer time night', long, '2027-03-28T20:59:59Z', 28, true],
    ['first summer midnight', long, '2027-03-28T21:00:00Z', 29, true],
    ['before the winter time night', short, '2027-10-30T20:59:59Z', 30, true],
    ['winter time night', short, '2027-10-30T21:00:00Z', 31, false],
    ['first winter midnight', short, '2027-10-31T22:00:00Z', 32, false],
  ] as const)('%s', (_, input, instant, day, needsOverride) => {
    const clock = at(instant);
    expect(probationProgress(input, clock).day).toBe(day);
    expect(passOutcome(input, clock).needsOverride).toBe(needsOverride);
  });
});

describe('automatic fill [VAC-02, D285]', () => {
  it.each([
    ['DRAFT', 2, false],
    ['OPEN', 1, false],
    ['OPEN', 2, true],
    ['OPEN', 3, true],
    ['ON_HOLD', 1, false],
    ['ON_HOLD', 2, true],
    ['FILLED', 2, false],
    ['CANCELLED', 2, false],
  ] as const)('%s with %i of 2 taken', (status, taken, expected) => {
    expect(
      fillsVacancy({ status, headcount: 2 }, [
        { stage: 'PROBATION', count: taken },
      ]),
    ).toBe(expected);
  });
});
