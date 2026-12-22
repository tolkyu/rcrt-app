import { kyivDate } from '../../../lib/kyiv-date';

export type KyivDate = ReturnType<typeof kyivDate>;

export function addWorkingDays(from: KyivDate, days: number): KyivDate {
  if (!Number.isInteger(days) || days < 0)
    throw new RangeError('INVALID_WORKING_DAYS');
  const date = new Date(`${from}T00:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== from
  )
    throw new RangeError('INVALID_KYIV_DATE');
  let remaining = days;
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) remaining -= 1;
  }
  return date.toISOString().slice(0, 10);
}

export function withinKyivDays(from: Date, now: Date, days: number): boolean {
  const lastDay = new Date(`${kyivDate(from)}T00:00:00Z`);
  lastDay.setUTCDate(lastDay.getUTCDate() + days);
  return (
    now.getTime() >= from.getTime() &&
    kyivDate(now) <= lastDay.toISOString().slice(0, 10)
  );
}
