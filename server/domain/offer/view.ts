import type { Clock } from '../clock';
import {
  effectiveStatus,
  latestOffer,
  type OfferFacts,
  type OfferStateFacts,
  type OfferStatus,
} from './model';

export type OfferViewState = OfferStatus | 'NONE' | 'PREPARING';

export const offerTermsVisible = (
  offer: Pick<OfferFacts, 'sentAt'>,
  readsDrafts: boolean,
): boolean => readsDrafts || offer.sentAt !== null;

export const listedOffers = (
  offers: readonly OfferFacts[],
  readsDrafts: boolean,
): readonly OfferFacts[] =>
  offers.filter((offer) => readsDrafts || offer.status !== 'DRAFT');

export function offerViewState(
  offers: readonly (OfferStateFacts & Pick<OfferFacts, 'versionNo'>)[],
  readsDrafts: boolean,
  clock: Clock,
): OfferViewState {
  const latest = latestOffer(offers);
  if (!latest) return 'NONE';
  if (latest.status === 'DRAFT' && !readsDrafts) return 'PREPARING';
  return effectiveStatus(latest, clock.now());
}
