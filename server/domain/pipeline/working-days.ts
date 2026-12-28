import { kyivDate } from '../../../lib/kyiv-date';

export type KyivDate = ReturnType<typeof kyivDate>;

function utcDay(day: KyivDate): Date {
  const date = new Date(`${day}T00:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== day
  )
    throw new RangeError('INVALID_KYIV_DATE');
  return date;
}

export function addCalendarDays(from: KyivDate, days: number): KyivDate {
  const date = utcDay(from);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function calendarDaysBetween(from: KyivDate, to: KyivDate): number {
  return (utcDay(to).getTime() - utcDay(from).getTime()) / 86_400_000;
}

export function addWorkingDays(from: KyivDate, days: number): KyivDate {
  if (!Number.isInteger(days) || days < 0)
    throw new RangeError('INVALID_WORKING_DAYS');
  const date = utcDay(from);
  let remaining = days;
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) remaining -= 1;
  }
  return date.toISOString().slice(0, 10);
}

export function withinKyivDays(from: Date, now: Date, days: number): boolean {
  return (
    now.getTime() >= from.getTime() &&
    kyivDate(now) <= addCalendarDays(kyivDate(from), days)
  );
}
