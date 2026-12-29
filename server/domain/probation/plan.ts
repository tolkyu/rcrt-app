import { kyivDate } from '../../../lib/kyiv-date';
import type { PermissionCode } from '../../authz/permissions';
import type { Stage, VacancyStatus } from '../../authz/types';
import type { Clock } from '../clock';
import { probationMovesFrom } from '../pipeline/transitions';
import { withinKyivDays, type KyivDate } from '../pipeline/working-days';
import {
  failOutcome,
  ownPassFrom,
  passOutcome,
  plannedEndDate,
  type ProbationFacts,
} from './period';

const UNDO_DAYS = 7;

export type ProbationCommand =
  | { readonly type: 'confirmFirstDay'; readonly startDate: KyivDate }
  | { readonly type: 'noShow'; readonly comment: string | null }
  | { readonly type: 'pass'; readonly comment: string | null }
  | {
      readonly type: 'fail';
      readonly reasonCode: string;
      readonly comment: string | null;
    }
  | {
      readonly type: 'correct';
      readonly startDate: KyivDate;
      readonly comment: string;
    }
  | { readonly type: 'undo'; readonly comment: string };

export interface ProbationCase {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
  readonly acceptedOffer: {
    readonly id: string;
    readonly versionNo: number;
    readonly days: number;
    readonly answeredOn: KyivDate;
    readonly confirmedStartDate: KyivDate;
  } | null;
  readonly activeInGroup: boolean;
  readonly vacancyTeamLeadId: string | null;
  readonly applicationCreatedAt: Date;
}

export type ProbationWrite =
  | {
      readonly type: 'confirmFirstDay';
      readonly offerId: string;
      readonly offerVersionNo: number;
      readonly startDate: KyivDate;
      readonly days: number;
      readonly plannedEndDate: KyivDate;
      readonly status: 'ACTIVE';
    }
  | {
      readonly type: 'noShow';
      readonly reasonCode: 'FIRST_DAY_NO_SHOW';
      readonly comment: string | null;
    }
  | {
      readonly type: 'pass';
      readonly status: 'PASSED';
      readonly actualEndDate: KyivDate;
      readonly early: boolean;
      readonly passedByOverride: boolean;
      readonly closedAt: Date;
      readonly comment: string | null;
    }
  | {
      readonly type: 'fail';
      readonly status: 'FAILED';
      readonly actualEndDate: KyivDate;
      readonly daysWorked: number;
      readonly failReasonCode: string;
      readonly closedAt: Date;
      readonly comment: string | null;
    }
  | {
      readonly type: 'correct';
      readonly startDate: KyivDate;
      readonly plannedEndDate: KyivDate;
      readonly comment: string;
    }
  | {
      readonly type: 'undo';
      readonly status: 'ACTIVE';
      readonly actualEndDate: null;
      readonly passedByOverride: false;
      readonly failReasonCode: null;
      readonly closedAt: null;
      readonly comment: string;
    };

export type ProbationRefusal =
  | 'INVALID_TRANSITION'
  | 'OFFER_NOT_ACCEPTED'
  | 'VACANCY_ON_HOLD'
  | 'VACANCY_NOT_OPEN'
  | 'DATE_IN_FUTURE'
  | 'DATE_BEFORE_ACCEPTANCE'
  | 'DATE_BEFORE_APPLICATION'
  | 'FIRST_DAY_NOT_REACHED'
  | 'PROBATION_MIN_30_DAYS'
  | 'PROBATION_ENDED'
  | 'PROBATION_EXTENSION_FORBIDDEN'
  | 'UNDO_WINDOW_EXPIRED'
  | 'ACTIVE_APPLICATION_IN_GROUP'
  | 'VACANCY_HAS_NO_TEAM_LEAD'
  | 'COMMENT_REQUIRED'
  | 'NOTHING_CHANGED';

type ProbationPlan =
  | { readonly ok: true; readonly write: ProbationWrite }
  | { readonly ok: false; readonly code: ProbationRefusal };

const refuse = (code: ProbationRefusal): ProbationPlan => ({ ok: false, code });
const accept = (write: ProbationWrite): ProbationPlan => ({ ok: true, write });
const blank = (comment: string | null) => !comment?.trim();
const earliestStart = ({
  acceptedOffer,
  applicationCreatedAt,
}: ProbationCase): KyivDate =>
  acceptedOffer?.answeredOn ?? kyivDate(applicationCreatedAt);

function stateRefusal(
  type: ProbationCommand['type'],
  current: ProbationFacts | null,
  facts: ProbationCase,
  clock: Clock,
): ProbationRefusal | null {
  switch (type) {
    case 'confirmFirstDay':
      if (!probationMovesFrom('confirmFirstDay', facts.stage) || current)
        return 'INVALID_TRANSITION';
      if (facts.vacancyStatus === 'ON_HOLD') return 'VACANCY_ON_HOLD';
      if (
        facts.vacancyDeleted ||
        (facts.vacancyStatus !== 'OPEN' && facts.vacancyStatus !== 'FILLED')
      )
        return 'VACANCY_NOT_OPEN';
      return facts.acceptedOffer ? null : 'OFFER_NOT_ACCEPTED';
    case 'noShow':
      if (!probationMovesFrom('noShow', facts.stage) || current)
        return 'INVALID_TRANSITION';
      if (!facts.acceptedOffer) return 'OFFER_NOT_ACCEPTED';
      return kyivDate(clock.now()) < facts.acceptedOffer.confirmedStartDate
        ? 'FIRST_DAY_NOT_REACHED'
        : null;
    case 'pass':
    case 'fail':
      return probationMovesFrom(type, facts.stage) &&
        current?.status === 'ACTIVE'
        ? null
        : 'INVALID_TRANSITION';
    case 'correct':
      return facts.stage === 'PROBATION' && current?.status === 'ACTIVE'
        ? null
        : 'INVALID_TRANSITION';
    case 'undo': {
      const closed =
        (current?.status === 'PASSED' && facts.stage === 'PROBATION_PASSED') ||
        (current?.status === 'FAILED' && facts.stage === 'PROBATION_FAILED');
      if (!closed || !current?.closedAt) return 'INVALID_TRANSITION';
      if (!withinKyivDays(current.closedAt, clock.now(), UNDO_DAYS))
        return 'UNDO_WINDOW_EXPIRED';
      if (facts.activeInGroup) return 'ACTIVE_APPLICATION_IN_GROUP';
      return facts.vacancyTeamLeadId ? null : 'VACANCY_HAS_NO_TEAM_LEAD';
    }
  }
}

export const isOwnPass = (
  actor: { readonly userId: string; readonly isAdmin: boolean },
  ownerId: string,
): boolean => !actor.isAdmin && actor.userId === ownerId;

export function probationPlan(
  current: ProbationFacts | null,
  command: ProbationCommand,
  facts: ProbationCase,
  grants: ReadonlySet<PermissionCode>,
  clock: Clock,
): ProbationPlan {
  const refusal = stateRefusal(command.type, current, facts, clock);
  if (refusal) return refuse(refusal);
  const offer = facts.acceptedOffer;
  switch (command.type) {
    case 'confirmFirstDay':
      if (!offer) return refuse('OFFER_NOT_ACCEPTED');
      if (command.startDate > kyivDate(clock.now()))
        return refuse('DATE_IN_FUTURE');
      if (command.startDate < offer.answeredOn)
        return refuse('DATE_BEFORE_ACCEPTANCE');
      return accept({
        type: command.type,
        offerId: offer.id,
        offerVersionNo: offer.versionNo,
        startDate: command.startDate,
        days: offer.days,
        plannedEndDate: plannedEndDate(command.startDate, offer.days),
        status: 'ACTIVE',
      });
    case 'noShow':
      return accept({
        type: command.type,
        reasonCode: 'FIRST_DAY_NO_SHOW',
        comment: command.comment,
      });
    case 'pass': {
      if (!current) return refuse('INVALID_TRANSITION');
      const { actualEndDate, early, needsOverride } = passOutcome(
        current,
        clock,
      );
      if (needsOverride && !grants.has('probation.pass.override'))
        return refuse('PROBATION_MIN_30_DAYS');
      if (needsOverride && blank(command.comment))
        return refuse('COMMENT_REQUIRED');
      return accept({
        type: command.type,
        status: 'PASSED',
        actualEndDate,
        early,
        passedByOverride: needsOverride,
        closedAt: clock.now(),
        comment: command.comment,
      });
    }
    case 'fail': {
      if (!current) return refuse('INVALID_TRANSITION');
      const { actualEndDate, afterEnd, daysWorked } = failOutcome(
        current,
        clock,
      );
      if (afterEnd && !grants.has('probation.fail.after_end'))
        return refuse('PROBATION_ENDED');
      if (afterEnd && blank(command.comment)) return refuse('COMMENT_REQUIRED');
      return accept({
        type: command.type,
        status: 'FAILED',
        actualEndDate,
        daysWorked,
        failReasonCode: command.reasonCode,
        closedAt: clock.now(),
        comment: command.comment,
      });
    }
    case 'correct':
      if (!current) return refuse('INVALID_TRANSITION');
      if (command.startDate > current.startDate)
        return refuse('PROBATION_EXTENSION_FORBIDDEN');
      if (command.startDate === current.startDate)
        return refuse('NOTHING_CHANGED');
      if (command.startDate < earliestStart(facts))
        return refuse(
          offer ? 'DATE_BEFORE_ACCEPTANCE' : 'DATE_BEFORE_APPLICATION',
        );
      if (blank(command.comment)) return refuse('COMMENT_REQUIRED');
      return accept({
        type: command.type,
        startDate: command.startDate,
        plannedEndDate: plannedEndDate(command.startDate, current.days),
        comment: command.comment,
      });
    case 'undo':
      if (blank(command.comment)) return refuse('COMMENT_REQUIRED');
      return accept({
        type: command.type,
        status: 'ACTIVE',
        actualEndDate: null,
        passedByOverride: false,
        failReasonCode: null,
        closedAt: null,
        comment: command.comment,
      });
  }
}

interface ProbationAction {
  readonly action: ProbationCommand['type'];
  readonly disabledFrom: KyivDate | null;
  readonly commentRequired: boolean;
}

const offered = (
  action: ProbationCommand['type'],
  commentRequired = false,
  disabledFrom: KyivDate | null = null,
): readonly ProbationAction[] => [{ action, disabledFrom, commentRequired }];

export function probationActions(
  current: ProbationFacts | null,
  facts: ProbationCase,
  grants: ReadonlySet<PermissionCode>,
  clock: Clock,
): readonly ProbationAction[] {
  const open = (type: ProbationCommand['type']) =>
    stateRefusal(type, current, facts, clock) === null;
  const simple = (
    type: ProbationCommand['type'],
    permission: PermissionCode,
    commentRequired = false,
  ) =>
    grants.has(permission) && open(type) ? offered(type, commentRequired) : [];
  const pass = (): readonly ProbationAction[] => {
    if (!current || !open('pass')) return [];
    const override = grants.has('probation.pass.override');
    if (passOutcome(current, clock).needsOverride) {
      if (override) return offered('pass', true);
      return grants.has('probation.pass')
        ? offered('pass', false, ownPassFrom(current))
        : [];
    }
    return override || grants.has('probation.pass') ? offered('pass') : [];
  };
  const fail = (): readonly ProbationAction[] => {
    if (!current || !grants.has('probation.fail') || !open('fail')) return [];
    if (!failOutcome(current, clock).afterEnd) return offered('fail');
    return grants.has('probation.fail.after_end') ? offered('fail', true) : [];
  };
  const correct = () =>
    current && current.startDate <= earliestStart(facts)
      ? []
      : simple('correct', 'probation.correct', true);
  return [
    ...simple('confirmFirstDay', 'application.move.probation'),
    ...simple('noShow', 'application.reject.hr'),
    ...pass(),
    ...fail(),
    ...correct(),
    ...simple('undo', 'probation.undo', true),
  ];
}
