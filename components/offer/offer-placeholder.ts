import type { OfferViewState } from '@/server/domain/offer/view';

export const offerPlaceholderClass = (state: OfferViewState) => {
  if (state === 'NONE') return 'block h-24 md:h-36';
  if (state === 'PREPARING') return 'block h-24';
  return state === 'SUPERSEDED' ? 'block h-80 md:h-72' : 'block h-96';
};
