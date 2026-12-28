import { kyivInputToIso } from '../../../lib/kyiv-datetime';
import { addCalendarDays, type KyivDate } from '../pipeline/working-days';
import type { OfferValidity } from './model';

export function validity(letterDate: KyivDate, days: number): OfferValidity {
  if (!Number.isInteger(days) || days < 1)
    throw new RangeError('INVALID_VALIDITY_DAYS');
  const validThrough = addCalendarDays(letterDate, days);
  const midnight = kyivInputToIso(`${addCalendarDays(validThrough, 1)}T00:00`);
  if (!midnight) throw new RangeError('INVALID_KYIV_DATE');
  return { validThrough, validUntil: new Date(midnight) };
}
