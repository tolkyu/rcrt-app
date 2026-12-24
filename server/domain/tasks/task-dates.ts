import { kyivDate } from '../../../lib/kyiv-date';

export const RECORDED_FOR_ME_DAYS = 3;
export const ATTENDANCE_DUE_HOURS = 2;
export const INVITE_URGENT_HOURS = 24;

export interface TaskDates {
  readonly today: string;
  readonly recordedFrom: string;
  readonly now: Date;
}

export function taskDates(now: Date): TaskDates {
  const today = kyivDate(now);
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - RECORDED_FOR_ME_DAYS);
  return { today, recordedFrom: from.toISOString().slice(0, 10), now };
}
