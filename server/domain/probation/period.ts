import { kyivDate } from '../../../lib/kyiv-date';
import type {
  PROBATION_PHASES,
  PROBATION_STATUSES,
} from '../../../lib/probation-options';
import type { Stage } from '../../authz/types';
import type { Clock } from '../clock';
import {
  addCalendarDays,
  calendarDaysBetween,
  type KyivDate,
} from '../pipeline/working-days';

const OWN_PASS_AFTER_DAYS = 30;

export type ProbationStatus = (typeof PROBATION_STATUSES)[number];
export type ProbationPhase = (typeof PROBATION_PHASES)[number];

export interface ProbationPeriod {
  readonly startDate: KyivDate;
  readonly days: number;
  readonly plannedEndDate: KyivDate;
}

export interface ProbationFacts extends ProbationPeriod {
  readonly status: ProbationStatus;
  readonly actualEndDate: KyivDate | null;
  readonly closedAt: Date | null;
}

export interface ProbationProgress {
  readonly day: number;
  readonly length: number;
  readonly daysLeft: number;
  readonly phase: ProbationPhase;
}

export function plannedEndDate(startDate: KyivDate, days: number): KyivDate {
  return addCalendarDays(startDate, days - 1);
}

export function probationProgress(
  period: ProbationPeriod,
  clock: Clock,
): ProbationProgress {
  const today = kyivDate(clock.now());
  const left = calendarDaysBetween(today, period.plannedEndDate);
  return {
    day: calendarDaysBetween(period.startDate, today) + 1,
    length: period.days,
    daysLeft: Math.max(left, 0),
    phase: left > 0 ? 'RUNNING' : left === 0 ? 'LAST_DAY' : 'OVERDUE',
  };
}

export function runningProbation(
  stage: Stage,
  period: ProbationPeriod | null,
  clock: Clock,
) {
  return stage === 'PROBATION' && period
    ? { probation: probationProgress(period, clock) }
    : {};
}

export function ownPassFrom(period: ProbationPeriod): KyivDate {
  return addCalendarDays(period.startDate, OWN_PASS_AFTER_DAYS);
}

const notAfterEnd = (period: ProbationPeriod, today: KyivDate): KyivDate =>
  today > period.plannedEndDate ? period.plannedEndDate : today;

export function passOutcome(period: ProbationPeriod, clock: Clock) {
  const today = kyivDate(clock.now());
  const actualEndDate = notAfterEnd(period, today);
  return {
    actualEndDate,
    early: actualEndDate < period.plannedEndDate,
    needsOverride: today < ownPassFrom(period),
  };
}

export function failOutcome(period: ProbationPeriod, clock: Clock) {
  const today = kyivDate(clock.now());
  const actualEndDate = notAfterEnd(period, today);
  return {
    actualEndDate,
    afterEnd: today > period.plannedEndDate,
    daysWorked: calendarDaysBetween(period.startDate, actualEndDate) + 1,
  };
}
