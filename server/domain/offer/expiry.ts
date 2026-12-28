import type { Stage } from '../../authz/types';
import type { Clock } from '../clock';
import {
  isLapsed,
  latestOffer,
  type OfferFacts,
  type OfferLifecycle,
} from './model';
import { expireWrite } from './supersede';
import type { OfferWrite } from './writes';

export function offerExpiry(
  offers: readonly (OfferLifecycle & Pick<OfferFacts, 'versionNo'>)[],
  offerId: string,
  stage: Stage,
  clock: Clock,
): OfferWrite | null {
  const latest = latestOffer(offers);
  const now = clock.now();
  return stage === 'OFFER' && latest?.id === offerId && isLapsed(latest, now)
    ? expireWrite(latest.id, now)
    : null;
}
