import { kyivDate } from '@/lib/kyiv-date';

const NOTICE_DAYS = 3;
export const UNDO_DAYS = 7;

export function kyivDayAfter(at: string, days: number): string {
  const day = new Date(`${kyivDate(new Date(at))}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function onBehalfNoticeActive(decidedAt: string, now: Date): boolean {
  return kyivDate(now) <= kyivDayAfter(decidedAt, NOTICE_DAYS);
}
