import { describe, expect, it } from 'vitest';
import { withinKyivDays } from '../../../server/domain/pipeline/working-days';
import {
  RECORDED_FOR_ME_DAYS,
  taskDates,
} from '../../../server/domain/tasks/task-dates';

describe('taskDates [PIPE-09, D196]', () => {
  it.each([
    ['2026-11-16T09:00:00Z', '2026-11-16', '2026-11-13'],
    ['2026-11-19T21:59:59Z', '2026-11-19', '2026-11-16'],
    ['2026-11-19T22:00:00Z', '2026-11-20', '2026-11-17'],
    ['2026-07-01T20:59:59Z', '2026-07-01', '2026-06-28'],
    ['2026-07-01T21:00:00Z', '2026-07-02', '2026-06-29'],
    ['2027-01-02T10:00:00Z', '2027-01-02', '2026-12-30'],
    ['2028-03-01T10:00:00Z', '2028-03-01', '2028-02-27'],
  ])(
    'at %s the Kyiv day is %s and the window starts %s',
    (iso, today, from) => {
      const now = new Date(iso);
      expect(taskDates(now)).toEqual({ today, recordedFrom: from, now });
    },
  );

  it('keeps a decision recorded on Monday until the end of Thursday in Kyiv, as withinKyivDays does', () => {
    const recorded = new Date('2026-11-16T10:00:00Z');
    const lastMoment = new Date('2026-11-19T21:59:59Z');
    const firstGone = new Date('2026-11-19T22:00:00Z');
    expect(RECORDED_FOR_ME_DAYS).toBe(3);
    expect(withinKyivDays(recorded, lastMoment, RECORDED_FOR_ME_DAYS)).toBe(
      true,
    );
    expect(withinKyivDays(recorded, firstGone, RECORDED_FOR_ME_DAYS)).toBe(
      false,
    );
    expect(taskDates(lastMoment).recordedFrom <= '2026-11-16').toBe(true);
    expect(taskDates(firstGone).recordedFrom <= '2026-11-16').toBe(false);
  });
});
