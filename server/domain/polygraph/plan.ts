import type { Stage, VacancyStatus } from '../../authz/types';
import type { Clock } from '../clock';
import {
  hasStarted,
  isOpenAttempt,
  type PolygraphAttemptFacts,
  type PolygraphStatus,
} from './attempt';

export type PolygraphCommand =
  | {
      readonly action: 'assign';
      readonly hrUserId: string;
      readonly take?: boolean;
      readonly handover?: boolean;
    }
  | {
      readonly action: 'schedule';
      readonly scheduledAt: Date;
      readonly city: string;
      readonly address: string;
    }
  | { readonly action: 'no-show' }
  | { readonly action: 'result' }
  | { readonly action: 'return' }
  | { readonly action: 'review'; readonly decision: 'CONFIRM' | 'NOT_CONFIRM' }
  | { readonly action: 'retake' }
  | { readonly action: 'reject' }
  | {
      readonly action: 'cancel';
      readonly by: 'REJECT' | 'WITHDRAW' | 'MOVE_BACK';
    };

export type PolygraphRefusal =
  | 'INVALID_TRANSITION'
  | 'STALE_STATE'
  | 'VACANCY_ON_HOLD'
  | 'VACANCY_NOT_OPEN'
  | 'POLYGRAPH_NOT_ASSIGNED'
  | 'POLYGRAPH_NOT_STARTED'
  | 'POLYGRAPH_STARTED'
  | 'TIME_IN_PAST'
  | 'NOTHING_CHANGED';

export type PolygraphPlan =
  | {
      readonly ok: true;
      readonly to: PolygraphStatus | null;
      readonly stage: Stage | null;
    }
  | { readonly ok: false; readonly code: PolygraphRefusal };

export interface PolygraphFacts {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
}

type VacancyRule =
  'START' | 'FIRST_SCHEDULE' | 'NEW_DATE' | 'PASS' | 'MOVE_BACK';

const HOLD = 'VACANCY_ON_HOLD';
const CLOSED = 'VACANCY_NOT_OPEN';

const VACANCY_RULES: Record<
  VacancyRule,
  Partial<Record<VacancyStatus, PolygraphRefusal>>
> = {
  START: { ON_HOLD: HOLD, CANCELLED: CLOSED, DRAFT: CLOSED },
  FIRST_SCHEDULE: {
    ON_HOLD: HOLD,
    FILLED: CLOSED,
    CANCELLED: CLOSED,
    DRAFT: CLOSED,
  },
  NEW_DATE: { CANCELLED: CLOSED, DRAFT: CLOSED },
  PASS: { ON_HOLD: HOLD, FILLED: CLOSED, CANCELLED: CLOSED, DRAFT: CLOSED },
  MOVE_BACK: { CANCELLED: CLOSED, DRAFT: CLOSED },
};

const refuse = (code: PolygraphRefusal): PolygraphPlan => ({ ok: false, code });

const accept = (
  to: PolygraphStatus | null,
  stage: Stage | null = null,
): PolygraphPlan => ({ ok: true, to, stage });

function byVacancy(
  rule: VacancyRule,
  facts: PolygraphFacts,
  accepted: PolygraphPlan,
): PolygraphPlan {
  const status = facts.vacancyDeleted ? 'CANCELLED' : facts.vacancyStatus;
  const code = VACANCY_RULES[rule][status];
  return code ? refuse(code) : accepted;
}

type Command<A extends PolygraphCommand['action']> = Extract<
  PolygraphCommand,
  { action: A }
>;

function assign(
  attempt: PolygraphAttemptFacts,
  command: Command<'assign'>,
  facts: PolygraphFacts,
): PolygraphPlan {
  const { status } = attempt;
  if (command.take && status !== 'UNASSIGNED' && isOpenAttempt(status))
    return refuse('STALE_STATE');
  if (status === 'UNASSIGNED')
    return byVacancy('START', facts, accept('ASSIGNED'));
  if (
    !isOpenAttempt(status) ||
    (status === 'PENDING_REVIEW' && !command.handover)
  )
    return refuse('INVALID_TRANSITION');
  return command.hrUserId === attempt.hrUserId
    ? refuse('NOTHING_CHANGED')
    : accept(status);
}

function schedule(
  attempt: PolygraphAttemptFacts,
  command: Command<'schedule'>,
  facts: PolygraphFacts,
  now: Date,
): PolygraphPlan {
  const { status, session } = attempt;
  if (status === 'UNASSIGNED') return refuse('POLYGRAPH_NOT_ASSIGNED');
  if (status !== 'ASSIGNED' && status !== 'SCHEDULED' && status !== 'NO_SHOW')
    return refuse('INVALID_TRANSITION');
  const planned = byVacancy(
    status === 'ASSIGNED' ? 'FIRST_SCHEDULE' : 'NEW_DATE',
    facts,
    accept('SCHEDULED'),
  );
  if (!planned.ok) return planned;
  if (status === 'SCHEDULED' && session && hasStarted(session, now))
    return refuse('POLYGRAPH_STARTED');
  if (command.scheduledAt.getTime() <= now.getTime())
    return refuse('TIME_IN_PAST');
  return session &&
    session.scheduledAt.getTime() === command.scheduledAt.getTime() &&
    session.city === command.city &&
    session.address === command.address
    ? refuse('NOTHING_CHANGED')
    : planned;
}

function afterStart(
  attempt: PolygraphAttemptFacts,
  now: Date,
  to: PolygraphStatus,
): PolygraphPlan {
  if (attempt.status !== 'SCHEDULED' || !attempt.session)
    return refuse('INVALID_TRANSITION');
  return hasStarted(attempt.session, now)
    ? accept(to)
    : refuse('POLYGRAPH_NOT_STARTED');
}

function review(
  attempt: PolygraphAttemptFacts,
  command: Command<'review'>,
  facts: PolygraphFacts,
): PolygraphPlan {
  if (attempt.status !== 'PENDING_REVIEW' || !attempt.outcome)
    return refuse('INVALID_TRANSITION');
  if (command.decision === 'NOT_CONFIRM') return accept('NOT_CONFIRMED');
  return attempt.outcome === 'FAIL'
    ? accept('FAILED')
    : byVacancy('PASS', facts, accept('PASSED', 'OFFER'));
}

const isRefusedResult = (status: PolygraphStatus) =>
  status === 'FAILED' || status === 'NOT_CONFIRMED';

function planAttempt(
  attempt: PolygraphAttemptFacts,
  command: Exclude<PolygraphCommand, { action: 'cancel' }>,
  facts: PolygraphFacts,
  now: Date,
): PolygraphPlan {
  switch (command.action) {
    case 'assign':
      return assign(attempt, command, facts);
    case 'schedule':
      return schedule(attempt, command, facts, now);
    case 'no-show':
      return afterStart(attempt, now, 'NO_SHOW');
    case 'result':
      return attempt.status === 'RESULT_RETURNED'
        ? accept('PENDING_REVIEW')
        : afterStart(attempt, now, 'PENDING_REVIEW');
    case 'return':
      return attempt.status === 'PENDING_REVIEW'
        ? accept('RESULT_RETURNED')
        : refuse('INVALID_TRANSITION');
    case 'review':
      return review(attempt, command, facts);
    case 'retake':
      return isRefusedResult(attempt.status)
        ? byVacancy('START', facts, accept('ASSIGNED'))
        : refuse('INVALID_TRANSITION');
    case 'reject':
      return isRefusedResult(attempt.status)
        ? accept(null, 'REJECTED')
        : refuse('INVALID_TRANSITION');
  }
}

export function polygraphPlan(
  attempt: PolygraphAttemptFacts | null,
  command: PolygraphCommand,
  facts: PolygraphFacts,
  clock: Clock,
): PolygraphPlan {
  if (command.action === 'cancel') {
    const leaving = accept(
      attempt && isOpenAttempt(attempt.status) ? 'CANCELLED' : null,
    );
    return command.by === 'MOVE_BACK'
      ? byVacancy('MOVE_BACK', facts, leaving)
      : leaving;
  }
  return attempt && facts.stage === 'POLYGRAPH'
    ? planAttempt(attempt, command, facts, clock.now())
    : refuse('INVALID_TRANSITION');
}
