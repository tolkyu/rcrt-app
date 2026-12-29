import type { KyivDate } from '../pipeline/working-days';

export function addCalendarMonths(from: KyivDate, months: number): KyivDate {
  const [year, month, day] = from.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}
