import { TZDate } from '@date-fns/tz';
import {
  addDays,
  addMonths,
  addYears,
  differenceInCalendarDays,
} from 'date-fns';
import type {
  PeriodEcho,
  StatisticsQuery,
} from '../../../lib/schemas/statistics';
import { statisticsQuerySchema } from '../../../lib/schemas/statistics';
import { ValidationError } from '../../http/errors';

export type PeriodInput = Pick<StatisticsQuery, 'period' | 'from' | 'to'>;

const date = (day: string) => new TZDate(`${day}T12:00:00Z`, 'UTC');
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
const shift = (day: string, count: number) => dayOf(addDays(date(day), count));

export function resolvePeriod(input: PeriodInput, today: string): PeriodEcho {
  const parsed = statisticsQuerySchema.safeParse(input);
  if (!parsed.success)
    throw new ValidationError(
      parsed.error.issues.map((issue) => ({
        path: `query.${issue.path.join('.')}`,
        code: issue.message,
      })),
    );
  const { period } = parsed.data;
  if (period !== 'CUSTOM' && (input.from || input.to))
    throw new ValidationError([{ path: 'query.from', code: 'custom_only' }]);
  const month = `${today.slice(0, 7)}-01`;
  let from: string;
  let to = today;
  let previousFrom: string;
  switch (period) {
    case 'CURRENT_MONTH':
      from = month;
      previousFrom = dayOf(addMonths(date(from), -1));
      break;
    case 'LAST_MONTH':
      to = shift(month, -1);
      from = dayOf(addMonths(date(month), -1));
      previousFrom = dayOf(addMonths(date(from), -1));
      break;
    case 'QUARTER':
      from = `${today.slice(0, 4)}-${String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
      previousFrom = dayOf(addMonths(date(from), -3));
      break;
    case 'YEAR':
      from = `${today.slice(0, 4)}-01-01`;
      previousFrom = dayOf(addYears(date(from), -1));
      break;
    case 'CUSTOM': {
      const errors = [];
      if (!input.from) errors.push({ path: 'query.from', code: 'required' });
      if (!input.to) errors.push({ path: 'query.to', code: 'required' });
      if (errors.length) throw new ValidationError(errors);
      from = input.from!;
      to = input.to!;
      if (from > to) errors.push({ path: 'query.from', code: 'after_end' });
      if (to > today) errors.push({ path: 'query.to', code: 'in_future' });
      const count = differenceInCalendarDays(date(to), date(from)) + 1;
      if (count > 366) errors.push({ path: 'query.to', code: 'too_long' });
      if (errors.length) throw new ValidationError(errors);
      return {
        from,
        to,
        previousFrom: shift(from, -count),
        previousTo: shift(from, -1),
      };
    }
  }
  const count = differenceInCalendarDays(date(to), date(from)) + 1;
  const candidate = shift(previousFrom, count - 1);
  const lastPrevious = shift(from, -1);
  return {
    from,
    to,
    previousFrom,
    previousTo: candidate < lastPrevious ? candidate : lastPrevious,
  };
}
