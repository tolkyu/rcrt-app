import { differenceInCalendarDays } from 'date-fns';
import { TZDate } from '@date-fns/tz';
import type { Clock } from './clock';

const KYIV = 'Europe/Kyiv';

export interface ProbationProgress {
  readonly day: number;
  readonly length: number;
  readonly daysLeft: number;
}

/** Kyiv calendar days, the start day being day 1 (seed day 35 = 34 days after the start). */
export function probationProgress(
  probation: { readonly startedAt: Date; readonly lengthDays: number },
  clock: Clock,
): ProbationProgress {
  const day =
    differenceInCalendarDays(
      new TZDate(clock.now(), KYIV),
      new TZDate(probation.startedAt, KYIV),
    ) + 1;
  return {
    day,
    length: probation.lengthDays,
    daysLeft: Math.max(probation.lengthDays - day, 0),
  };
}
