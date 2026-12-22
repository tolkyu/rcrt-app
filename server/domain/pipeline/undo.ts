import type { Stage } from '../../authz/types';
import { withinKyivDays } from './working-days';

export type ActiveStage = Exclude<
  Stage,
  'REJECTED' | 'WITHDRAWN' | 'PROBATION_FAILED' | 'PROBATION_PASSED'
>;

export interface UndoFacts {
  readonly closedAt: Date;
  readonly closedBy: string;
  readonly closedFromStage: ActiveStage | null;
  readonly handoverDueAt: Date | null;
  readonly handoverAt: Date | null;
  readonly routed: boolean;
}

export type UndoDecision =
  | {
      readonly ok: true;
      readonly window: '5S' | '7D';
      readonly compensateHandover: boolean;
    }
  | {
      readonly ok: false;
      readonly code:
        'PASSED_ON_TO_NEXT_TL' | 'UNDO_WINDOW_EXPIRED' | 'UNDO_NOT_AVAILABLE';
    };

export interface UndoActor {
  readonly id: string;
  readonly canUndo7d: boolean;
  readonly canClose: boolean;
}

export interface UndoPolicy {
  readonly deciderGraceMs: number;
  readonly headRecruiterDays: 7;
}

export function undoDecision(
  facts: UndoFacts,
  actor: UndoActor,
  now: Date,
  policy: UndoPolicy,
): UndoDecision {
  if (facts.closedFromStage === null)
    return { ok: false, code: 'UNDO_NOT_AVAILABLE' };
  if (facts.routed) return { ok: false, code: 'PASSED_ON_TO_NEXT_TL' };
  const decider =
    actor.id === facts.closedBy &&
    actor.canClose &&
    facts.handoverDueAt !== null;
  if (!decider && !actor.canUndo7d)
    return { ok: false, code: 'UNDO_NOT_AVAILABLE' };
  if (now.getTime() < facts.closedAt.getTime())
    return { ok: false, code: 'UNDO_NOT_AVAILABLE' };
  if (
    decider &&
    facts.handoverDueAt !== null &&
    now.getTime() <= facts.handoverDueAt.getTime() + policy.deciderGraceMs
  )
    return {
      ok: true,
      window: '5S',
      compensateHandover: facts.handoverAt !== null,
    };
  if (
    actor.canUndo7d &&
    withinKyivDays(facts.closedAt, now, policy.headRecruiterDays)
  )
    return {
      ok: true,
      window: '7D',
      compensateHandover: facts.handoverAt !== null,
    };
  return { ok: false, code: 'UNDO_WINDOW_EXPIRED' };
}
