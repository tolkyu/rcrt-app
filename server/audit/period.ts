import 'server-only';
import { TZDate } from '@date-fns/tz';
import { addDays, differenceInCalendarDays } from 'date-fns';
import { kyivDate } from '../../lib/kyiv-date';

const KYIV = 'Europe/Kyiv';

function kyivMidnight(date: string) {
  const [year, month, day] = date.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  return new TZDate(year, month - 1, day, KYIV);
}

export function kyivDateBounds(from?: string, to?: string) {
  return {
    from: from ? new Date(kyivMidnight(from).getTime()) : undefined,
    to: to ? new Date(addDays(kyivMidnight(to), 1).getTime()) : undefined,
  };
}

export function periodDays(from: string, to: string) {
  return differenceInCalendarDays(kyivMidnight(to), kyivMidnight(from)) + 1;
}

export function kyivDayWindow(at: Date) {
  const start = kyivMidnight(kyivDate(at));
  const end = addDays(start, 1);
  return {
    start: new Date(start.getTime()),
    retryAfter: Math.ceil((end.getTime() - at.getTime()) / 1000),
  };
}
