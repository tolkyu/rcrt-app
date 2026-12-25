import type { POLYGRAPH_CONFLICT_CODES } from '../../../lib/polygraph-options';
import type { Stage, VacancyStatus } from '../../authz/types';
import type { Clock } from '../clock';
import {
  isOpenAttempt,
  type PolygraphAttemptFacts,
  type PolygraphStatus,
} from './attempt';

export type PolygraphCommand =
  | { readonly type: 'assign'; readonly handover: boolean }
  | { readonly type: 'take' }
  | {
      readonly type: 'schedule';
      readonly scheduledAt: Date;
      readonly city: string;
      readonly address: string;
    }
  | { readonly type: 'noShow'; readonly comment: string }
  | {
      readonly type: 'result';
      readonly comment: string;
      readonly hasFile: boolean;
    }
  | { readonly type: 'return'; readonly comment: string }
  | { readonly type: 'confirm' }
  | { readonly type: 'notConfirm'; readonly comment: string }
  | { readonly type: 'retake'; readonly comment: string }
  | { readonly type: 'reject'; readonly comment: string };

export type PolygraphRefusal =
  | Extract<
      (typeof POLYGRAPH_CONFLICT_CODES)[number],
      | 'INVALID_TRANSITION'
      | 'STALE_STATE'
      | 'VACANCY_ON_HOLD'
      | 'VACANCY_NOT_OPEN'
      | 'POLYGRAPH_NOT_STARTED'
      | 'POLYGRAPH_STARTED'
      | 'POLYGRAPH_NOT_ASSIGNED'
    >
  | 'INPUT_REQUIRED'
  | 'TIME_IN_PAST'
  | 'NOTHING_CHANGED'
  | 'FILE_REQUIRED';

export interface PolygraphFacts {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
}

export type PolygraphPlan =
  | {
      readonly ok: true;
      readonly to: PolygraphStatus;
      readonly stage: Stage | null;
    }
  | { readonly ok: false; readonly code: PolygraphRefusal };

type VacancyGate = 'ASSIGNING' | 'ADVANCING' | 'NEW_DATE';
type VacancyRefusals = Partial<Record<VacancyStatus, PolygraphRefusal>>;

const VACANCY_REFUSALS: Record<VacancyGate, VacancyRefusals> = {
  ASSIGNING: {
    DRAFT: 'VACANCY_NOT_OPEN',
    ON_HOLD: 'VACANCY_ON_HOLD',
    CANCELLED: 'VACANCY_NOT_OPEN',
  },
  ADVANCING: {
    DRAFT: 'VACANCY_NOT_OPEN',
    ON_HOLD: 'VACANCY_ON_HOLD',
    FILLED: 'VACANCY_NOT_OPEN',
    CANCELLED: 'VACANCY_NOT_OPEN',
  },
  NEW_DATE: {
    DRAFT: 'VACANCY_NOT_OPEN',
    CANCELLED: 'VACANCY_NOT_OPEN',
  },
};

const refuse = (code: PolygraphRefusal): PolygraphPlan => ({ ok: false, code });
const invalid = refuse('INVALID_TRANSITION');

const move = (
  to: PolygraphStatus,
  stage: Stage | null = null,
): PolygraphPlan => ({ ok: true, to, stage });

function gated(
  gate: VacancyGate,
  facts: PolygraphFacts,
  plan: PolygraphPlan,
): PolygraphPlan {
  const status = facts.vacancyDeleted ? 'CANCELLED' : facts.vacancyStatus;
  const code = VACANCY_REFUSALS[gate][status];
  return code ? refuse(code) : plan;
}

const blank = (text: string) => text.trim() === '';
const started = (
  attempt: Pick<PolygraphAttemptFacts, 'scheduledAt'>,
  now: Date,
) =>
  attempt.scheduledAt !== null &&
  attempt.scheduledAt.getTime() <= now.getTime();
const rejectable = (status: PolygraphStatus) =>
  status === 'FAILED' || status === 'NOT_CONFIRMED';

function assignPlan(
  attempt: PolygraphAttemptFacts,
  handover: boolean,
  facts: PolygraphFacts,
): PolygraphPlan {
  switch (attempt.status) {
    case 'UNASSIGNED':
      return gated('ASSIGNING', facts, move('ASSIGNED'));
    case 'ASSIGNED':
    case 'SCHEDULED':
    case 'NO_SHOW':
    case 'RESULT_RETURNED':
      return move(attempt.status);
    case 'PENDING_REVIEW':
      return handover ? move(attempt.status) : invalid;
    default:
      return invalid;
  }
}

function schedulePlan(
  attempt: PolygraphAttemptFacts,
  command: Extract<PolygraphCommand, { type: 'schedule' }>,
  facts: PolygraphFacts,
  now: Date,
): PolygraphPlan {
  const { status } = attempt;
  if (status === 'UNASSIGNED') return refuse('POLYGRAPH_NOT_ASSIGNED');
  if (status !== 'ASSIGNED' && status !== 'SCHEDULED' && status !== 'NO_SHOW')
    return invalid;
  if (status === 'SCHEDULED' && started(attempt, now))
    return refuse('POLYGRAPH_STARTED');
  const planned = gated(
    status === 'ASSIGNED' ? 'ADVANCING' : 'NEW_DATE',
    facts,
    move('SCHEDULED'),
  );
  if (!planned.ok) return planned;
  if (blank(command.city) || blank(command.address))
    return refuse('INPUT_REQUIRED');
  if (command.scheduledAt.getTime() <= now.getTime())
    return refuse('TIME_IN_PAST');
  const unchanged =
    status === 'SCHEDULED' &&
    attempt.scheduledAt?.getTime() === command.scheduledAt.getTime() &&
    attempt.city === command.city &&
    attempt.address === command.address;
  return unchanged ? refuse('NOTHING_CHANGED') : planned;
}

export function resultRefusal(
  attempt: Pick<PolygraphAttemptFacts, 'status' | 'scheduledAt'>,
  now: Date,
): 'INVALID_TRANSITION' | 'POLYGRAPH_NOT_STARTED' | null {
  if (attempt.status === 'RESULT_RETURNED') return null;
  if (attempt.status !== 'SCHEDULED') return 'INVALID_TRANSITION';
  return started(attempt, now) ? null : 'POLYGRAPH_NOT_STARTED';
}

function resultPlan(
  attempt: PolygraphAttemptFacts,
  command: Extract<PolygraphCommand, { type: 'result' }>,
  now: Date,
): PolygraphPlan {
  const refusal = resultRefusal(attempt, now);
  if (refusal) return refuse(refusal);
  if (!attempt.result && !command.hasFile) return refuse('FILE_REQUIRED');
  return blank(command.comment)
    ? refuse('INPUT_REQUIRED')
    : move('PENDING_REVIEW');
}

export function polygraphPlan(
  attempt: PolygraphAttemptFacts | null,
  command: PolygraphCommand,
  facts: PolygraphFacts,
  clock: Clock,
): PolygraphPlan {
  if (facts.stage !== 'POLYGRAPH' || !attempt) return invalid;
  const now = clock.now();
  const { status, result } = attempt;
  switch (command.type) {
    case 'assign':
      return assignPlan(attempt, command.handover, facts);
    case 'take':
      if (status === 'UNASSIGNED')
        return gated('ASSIGNING', facts, move('ASSIGNED'));
      return isOpenAttempt(status) ? refuse('STALE_STATE') : invalid;
    case 'schedule':
      return schedulePlan(attempt, command, facts, now);
    case 'noShow':
      if (status !== 'SCHEDULED') return invalid;
      if (!started(attempt, now)) return refuse('POLYGRAPH_NOT_STARTED');
      return blank(command.comment)
        ? refuse('INPUT_REQUIRED')
        : move('NO_SHOW');
    case 'result':
      return resultPlan(attempt, command, now);
    case 'return':
      if (status !== 'PENDING_REVIEW' || !result || result.returnedAt)
        return invalid;
      return blank(command.comment)
        ? refuse('INPUT_REQUIRED')
        : move('RESULT_RETURNED');
    case 'confirm':
      if (status !== 'PENDING_REVIEW' || !result || result.returnedAt)
        return invalid;
      return result.outcome === 'PASS'
        ? gated('ADVANCING', facts, move('PASSED', 'OFFER'))
        : move('FAILED');
    case 'notConfirm':
      if (status !== 'PENDING_REVIEW' || !result || result.returnedAt)
        return invalid;
      return blank(command.comment)
        ? refuse('INPUT_REQUIRED')
        : move('NOT_CONFIRMED');
    case 'retake':
      if (!rejectable(status)) return invalid;
      return blank(command.comment)
        ? refuse('INPUT_REQUIRED')
        : gated('ASSIGNING', facts, move('ASSIGNED'));
    case 'reject':
      if (!rejectable(status)) return invalid;
      return blank(command.comment)
        ? refuse('INPUT_REQUIRED')
        : move(status, 'REJECTED');
    default: {
      const unreachable: never = command;
      throw new Error(`Unhandled command ${JSON.stringify(unreachable)}`);
    }
  }
}
