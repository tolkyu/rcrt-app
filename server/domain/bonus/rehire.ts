import type { KyivDate } from '../pipeline/working-days';
import { addCalendarMonths } from './months';

const REHIRE_BLOCK_MONTHS = 12;

export function isRehireBlocked(
  formerEmployee: boolean,
  leftOn: KyivDate | null,
  addedOn: KyivDate,
): boolean {
  return (
    formerEmployee &&
    (leftOn === null ||
      addedOn < addCalendarMonths(leftOn, REHIRE_BLOCK_MONTHS))
  );
}
