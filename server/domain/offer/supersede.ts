import { isLapsed, type OfferFacts, type SupersededCause } from './model';
import type { OfferWrite } from './writes';

export const expireWrite = (offerId: string, now: Date): OfferWrite => ({
  type: 'expired',
  offerId,
  expiredAt: now,
});

export const supersedeWrites = (
  offer: OfferFacts,
  cause: SupersededCause,
  now: Date,
  comment: string | null = null,
): readonly OfferWrite[] => [
  ...(isLapsed(offer, now) ? [expireWrite(offer.id, now)] : []),
  { type: 'superseded', offerId: offer.id, cause, comment },
];
