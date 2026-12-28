import type { Clock } from '../clock';
import type { OfferSupersededCause } from '../../../lib/offer-options';
import type { OfferLifecycle, OfferStatus } from './model';
import { supersedeWrites } from './supersede';
import type { OfferWrite } from './writes';

export type OfferExit = 'REJECTED' | 'WITHDRAWN' | 'POLYGRAPH';

const CLOSED_STATUSES: readonly OfferStatus[] = [
  'DRAFT',
  'SENT',
  'DECLINED',
  'EXPIRED',
];

const EXIT: Record<
  OfferExit,
  { cause: OfferSupersededCause; statuses: readonly OfferStatus[] }
> = {
  REJECTED: { cause: 'CLOSED', statuses: CLOSED_STATUSES },
  WITHDRAWN: { cause: 'CLOSED', statuses: CLOSED_STATUSES },
  POLYGRAPH: {
    cause: 'MOVED_BACK',
    statuses: [...CLOSED_STATUSES, 'ACCEPTED'],
  },
};

export function offerExit(
  offers: readonly OfferLifecycle[],
  to: OfferExit,
  clock: Clock,
): readonly OfferWrite[] {
  const { cause, statuses } = EXIT[to];
  const now = clock.now();
  return offers
    .filter((offer) => statuses.includes(offer.status))
    .flatMap((offer) => supersedeWrites(offer, cause, now));
}
