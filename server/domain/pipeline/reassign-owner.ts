import { ACTIVE_APPLICATION_STAGES } from '../../../lib/candidate-options';

export type ReassignRefusal =
  'STALE_STATE' | 'INVALID_TRANSITION' | 'OWNER_UNCHANGED';

export function reassignRefusal(facts: {
  readonly storedVersion: number;
  readonly expectedVersion: number;
  readonly stage: string;
  readonly currentOwnerId: string;
  readonly nextOwnerId: string;
}): ReassignRefusal | null {
  if (facts.storedVersion !== facts.expectedVersion) return 'STALE_STATE';
  if (!ACTIVE_APPLICATION_STAGES.some((stage) => stage === facts.stage))
    return 'INVALID_TRANSITION';
  if (facts.currentOwnerId === facts.nextOwnerId) return 'OWNER_UNCHANGED';
  return null;
}
