import { kyivInputToIso } from '../../../lib/kyiv-datetime';
import type { KyivDate } from '../pipeline/working-days';
import type { OfferValidity } from './model';

function addCalendarDays(from: KyivDate, days: number): KyivDate {
  const date = new Date(`${from}T00:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== from
  )
    throw new RangeError('INVALID_KYIV_DATE');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function validity(letterDate: KyivDate, days: number): OfferValidity {
  if (!Number.isInteger(days) || days < 1)
    throw new RangeError('INVALID_VALIDITY_DAYS');
  const validThrough = addCalendarDays(letterDate, days);
  const midnight = kyivInputToIso(`${addCalendarDays(validThrough, 1)}T00:00`);
  if (!midnight) throw new RangeError('INVALID_KYIV_DATE');
  return { validThrough, validUntil: new Date(midnight) };
}
