import { BONUS_PART_STATES } from './bonus-options';
import type { BonusPartListQuery } from './schemas/bonus-parts';

export function bonusPartFilters(params: URLSearchParams, ownOnly: boolean) {
  const state = BONUS_PART_STATES.find(
    (value) => value === params.get('state'),
  );
  const id = (key: string) => {
    const value = params.get(key);
    return value &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      )
      ? value.toLowerCase()
      : undefined;
  };
  const month = params.get('payoutMonth');
  return {
    ...(state && { state }),
    ...(id('positionId') && { positionId: id('positionId') }),
    ...(!ownOnly && id('verticalId') && { verticalId: id('verticalId') }),
    ...(!ownOnly && id('recipientId') && { recipientId: id('recipientId') }),
    ...(month &&
      /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month) && { payoutMonth: month }),
    sort: !ownOnly && params.get('sort') === 'recipient' ? 'recipient' : 'date',
  } satisfies BonusPartListQuery;
}
export type BonusPartFilters = ReturnType<typeof bonusPartFilters>;
