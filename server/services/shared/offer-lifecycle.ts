import type { OfferLifecycle } from '../../domain/offer/model';
import type { LockedOfferVersion } from '../../repositories/offer';

export function lifecycleOf(row: LockedOfferVersion): OfferLifecycle {
  const { id, status, letterDate, validThrough, validUntil } = row;
  const term =
    letterDate && validThrough && validUntil
      ? { letterDate, validThrough, validUntil }
      : null;
  return { id, status, term };
}
