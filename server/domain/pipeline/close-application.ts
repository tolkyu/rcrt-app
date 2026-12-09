import type { APPLICATION_STAGES } from '../../../lib/candidate-options';

type ApplicationStage = (typeof APPLICATION_STAGES)[number];

export type CloseRefusal = 'STALE_STATE' | 'INVALID_TRANSITION';

export interface CloseFacts {
  readonly storedVersion: number;
  readonly expectedVersion: number;
  readonly stage: ApplicationStage;
}

export function closeRefusal(facts: CloseFacts): CloseRefusal | null {
  if (facts.storedVersion !== facts.expectedVersion) return 'STALE_STATE';
  if (facts.stage !== 'NEW') return 'INVALID_TRANSITION';
  return null;
}

export interface ReasonFacts {
  readonly exists: boolean;
  readonly active: boolean;
  readonly requiresComment: boolean;
}

export type ReasonRefusal =
  | { readonly path: 'body.reasonCode'; readonly code: 'unknown_reason' }
  | { readonly path: 'body.comment'; readonly code: 'required' };

export function rejectReasonRefusal(
  reason: ReasonFacts,
  comment: string | undefined,
): ReasonRefusal | null {
  if (!reason.exists || !reason.active)
    return { path: 'body.reasonCode', code: 'unknown_reason' };
  if (reason.requiresComment && !comment)
    return { path: 'body.comment', code: 'required' };
  return null;
}
