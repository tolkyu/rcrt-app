import type { PermissionCode } from '../../authz/permissions';
import type { Clock } from '../clock';
import { offerRefusal } from './gate';
import type { OfferCaseFacts, OfferFacts } from './model';
import { OFFER_PERMISSIONS, type OfferAction } from './rules';

const ACTIONS = Object.keys(OFFER_PERMISSIONS) as OfferAction[];

export function offerActions(
  offers: readonly OfferFacts[],
  facts: OfferCaseFacts,
  grants: ReadonlySet<PermissionCode>,
  clock: Clock,
): readonly OfferAction[] {
  const now = clock.now();
  return ACTIONS.filter(
    (action) =>
      grants.has(OFFER_PERMISSIONS[action]) &&
      offerRefusal(offers, action, facts, now) === null,
  );
}
