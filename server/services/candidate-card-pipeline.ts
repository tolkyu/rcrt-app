import { z } from 'zod';
import {
  APPLICATION_ACTIONS,
  type ApplicationActionCode,
  VACANCY_WARNINGS,
} from '../../lib/application-actions';
import {
  ACTIVE_APPLICATION_STAGES,
  isHrStage,
} from '../../lib/candidate-options';
import { kyivDate } from '../../lib/kyiv-date';
import type { CandidateCardApplication } from '../../lib/schemas/candidate-card';
import { readsScreening } from '../authz/application-screening';
import { routesForAnyOwner } from '../authz/candidate-scope';
import { can } from '../authz/can';
import type { AuthContext } from '../authz/context';
import type { Stage, UserId, VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { forceTargets, forceTeamLeadId } from '../domain/pipeline/force-move';
import {
  type ApplicationState,
  type MachineContext,
} from '../domain/pipeline/machine';
import type { PipelinePermission } from '../domain/pipeline/transitions';
import { logger } from '../observability/logger';
import type { CardApplicationRow } from '../repositories/candidate-card-application';
import { cardInterviewRowSchema } from '../repositories/candidate-card-interview';
import { UNDO_POLICY } from './application-transition';
import { releasedActions, releasedBlocked } from './shared/pipeline-release';

type Pipeline = Pick<
  CandidateCardApplication,
  | 'subState'
  | 'onBehalf'
  | 'overdue'
  | 'actions'
  | 'blocked'
  | 'screening'
  | 'screeningAt'
  | 'interviewAt'
  | 'interview'
  | 'teamLeadName'
  | 'canManageInterview'
  | 'vacancyWarning'
  | 'verticalId'
  | 'meetLinkStored'
  | 'screeningMeetUrl'
  | 'candidateNoShows'
  | 'decidedAt'
  | 'forceTargets'
>;

const LISTING_MEET_URL = 'listing';

const isActive = (stage: Stage) =>
  (ACTIVE_APPLICATION_STAGES as readonly Stage[]).includes(stage);

const screeningData = z.object({
  screeningNotes: z.string(),
  tlSummary: z.string(),
});

const isCardAction = (action: string): action is ApplicationActionCode =>
  (APPLICATION_ACTIONS as readonly string[]).includes(action);

function interviewRow(app: CardApplicationRow) {
  if (app.interview === null) return null;
  const parsed = cardInterviewRowSchema.safeParse(parseJson(app.interview));
  if (parsed.success) return parsed.data;
  logger.warn({ applicationId: app.id }, 'interview payload rejected');
  return null;
}

function interviewOf(
  app: CardApplicationRow,
  disclosed: boolean,
): Pick<Pipeline, 'interview' | 'interviewAt'> {
  const row = interviewRow(app);
  if (!row) return {};
  const { feedback, id, ...facts } = row;
  const planned =
    app.stage === 'TL_INTERVIEW' &&
    (row.status === 'SCHEDULED' || row.status === 'RESCHEDULE_PENDING');
  return {
    ...(planned ? { interviewAt: row.scheduledAt } : {}),
    interview: {
      ...facts,
      ...(id !== undefined && !app.vacancyDeleted ? { id } : {}),
      ...(disclosed && feedback !== undefined ? { feedback } : {}),
    },
  };
}

function interviewFacts(
  app: CardApplicationRow,
): ApplicationState['interview'] {
  if (app.stage === 'IN_WORK')
    return app.screeningAt === null
      ? null
      : {
          kind: 'SCREENING',
          status: 'SCHEDULED',
          scheduledAt: new Date(app.screeningAt),
          pending: null,
        };
  const row = interviewRow(app);
  return (
    row && {
      kind: 'TL_INTERVIEW',
      status: row.status,
      scheduledAt: new Date(row.scheduledAt),
      pending: row.reschedule?.status ?? null,
    }
  );
}

function stateOf(app: CardApplicationRow): ApplicationState {
  return {
    interview: interviewFacts(app),
    stage: app.stage,
    version: app.version,
    vacancyStatus: app.vacancyStatus,
    teamLeadId: app.teamLeadId,
    vacancyTeamLeadId: app.vacancyTeamLeadId,
    tlDecision: app.tlDecision,
    meetUrl: LISTING_MEET_URL,
    undo:
      app.stage === 'REJECTED' && app.closedAt && app.closedBy
        ? {
            closedAt: app.closedAt,
            closedBy: app.closedBy,
            closedFromStage: app.closedFromStage,
            handoverDueAt: app.handoverDueAt,
            handoverAt: app.handoverAt,
            routed: app.routed,
          }
        : null,
    systemRejection: app.systemRejection,
    activeInGroup: app.activeInGroup,
    vacancyDeleted: app.vacancyDeleted,
  };
}

function vacancyWarningOf(
  app: CardApplicationRow,
): Pick<Pipeline, 'vacancyWarning'> {
  const warning = VACANCY_WARNINGS.find((item) => item === app.vacancyStatus);
  return warning && isActive(app.stage) ? { vacancyWarning: warning } : {};
}

function machineOf(
  ctx: RequestContext,
  app: CardApplicationRow,
): MachineContext {
  const atHrStage = isHrStage(app.stage);
  const held: readonly [boolean, PipelinePermission][] = [
    [app.can.moveInWork, 'application.move.in_work'],
    [app.can.moveSubmitted, 'application.move.submitted_to_tl'],
    [app.can.tlDecision, 'application.tl_decision'],
    [app.can.tlOnBehalf, 'application.tl_decision.on_behalf'],
    [
      app.can.moveBack,
      atHrStage
        ? 'application.move_back.hr'
        : 'application.move_back.recruiting',
    ],
    [app.can.undoReject, 'application.reject.undo'],
    [
      app.canReject,
      atHrStage ? 'application.reject.hr' : 'application.reject.recruiting',
    ],
    [app.can.interviewReject, 'application.interview.reject'],
    [app.can.moveTlInterview, 'application.move.tl_interview'],
    [app.can.interviewManage, 'application.interview.manage'],
    [app.can.movePolygraph, 'application.move.polygraph'],
    [app.can.rescheduleRequest, 'application.interview.reschedule_request'],
    [app.canWithdraw, 'application.withdraw'],
  ];
  const ownerMoves = [
    'application.move.in_work',
    'application.move.submitted_to_tl',
  ] as const;
  return {
    actorId: ctx.auth.userId,
    rolePermissions: new Set(
      ownerMoves.filter((code) =>
        ctx.auth.grants
          .get(code)
          ?.some(
            (grant) =>
              grant.verticalIds === 'ALL' ||
              grant.verticalIds.some((id) => id === app.verticalId),
          ),
      ),
    ),
    permissions: new Set(
      held.filter(([allowed]) => allowed).map(([, code]) => code),
    ),
    clock: ctx.clock,
    undoPolicy: UNDO_POLICY,
    canUndoClose:
      app.closedFromStage === 'TL_INTERVIEW'
        ? app.can.interviewReject
        : app.can.tlDecision || app.can.tlOnBehalf,
  };
}

export function moveBackEndsAccess(
  auth: AuthContext,
  app: Pick<
    CardApplicationRow,
    'id' | 'verticalId' | 'stage' | 'sourcerId' | 'teamLeadId'
  > & { readonly owner: { readonly id: string } },
  to: Stage,
): boolean {
  return !can(auth, 'application.read', {
    type: 'application',
    id: app.id,
    verticalId: app.verticalId as VerticalId,
    stage: to,
    maxStageReached: to,
    ownerId: app.owner.id as UserId,
    sourcerId: app.sourcerId as UserId,
    teamLeadId: app.teamLeadId as UserId | null,
    splitRecipientIds: [],
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function screeningOf(app: CardApplicationRow): Pipeline['screening'] {
  if (app.screening === null) return null;
  const parsed = screeningData.safeParse(parseJson(app.screening));
  if (!parsed.success) {
    logger.warn({ applicationId: app.id }, 'screening payload rejected');
    return null;
  }
  return { notes: parsed.data.screeningNotes, summary: parsed.data.tlSummary };
}

function forceTargetsOf(
  app: CardApplicationRow,
): Pick<Pipeline, 'forceTargets'> {
  if (app.polygraphProven === null) return {};
  const targets = forceTargets({
    stage: app.stage,
    vacancyStatus: app.vacancyStatus,
    vacancyDeleted: app.vacancyDeleted,
    hasTeamLead:
      forceTeamLeadId(app.stage, {
        application: app.teamLeadId,
        vacancy: app.vacancyTeamLeadId,
      }) !== null,
    polygraphProven: app.polygraphProven,
  });
  return targets.length ? { forceTargets: [...targets] } : {};
}

export function presentPipeline(
  ctx: RequestContext,
  app: CardApplicationRow,
): Pipeline {
  const subState =
    app.stage === 'SUBMITTED_TO_TL' && app.tlDecision !== null
      ? app.tlDecision === 'PENDING'
        ? ('TL_PENDING' as const)
        : ('TL_ACCEPTED' as const)
      : null;
  const state = stateOf(app);
  const machine = machineOf(ctx, app);
  const actions = releasedActions(state, machine).flatMap(
    ({ action, to, onBehalf, undo }) =>
      isCardAction(action)
        ? [
            {
              action,
              to,
              onBehalf,
              undoWindow: undo?.window ?? null,
              ...(action === 'MOVE_BACK'
                ? { losesAccess: moveBackEndsAccess(ctx.auth, app, to) }
                : {}),
            },
          ]
        : [],
  );
  const offer =
    app.handoverOffer !== null &&
    app.can.route &&
    (app.handoverOffer !== 'PICK_HEAD' ||
      routesForAnyOwner(ctx.auth, app.verticalId))
      ? app.handoverOffer
      : null;
  return {
    ...(offer ? { offer } : {}),
    subState,
    meetLinkStored: app.meetLinkStored,
    decidedAt: app.tlDecidedAt?.toISOString() ?? null,
    onBehalf:
      app.tlDecidedBy !== null &&
      app.tlDecidedBy !== (app.tlDecidedFor ?? app.teamLeadId),
    overdue:
      subState === 'TL_PENDING' &&
      app.tlRemindOn !== null &&
      app.tlRemindOn <= kyivDate(ctx.clock.now()),
    actions,
    blocked: releasedBlocked(state, machine),
    teamLeadName: app.teamLeadName,
    canManageInterview: app.can.interviewManage,
    ...forceTargetsOf(app),
    ...vacancyWarningOf(app),
    verticalId: app.verticalId,
    ...(app.screeningAt === null ? {} : { screeningAt: app.screeningAt }),
    ...(app.screeningMeetUrl === null
      ? {}
      : { screeningMeetUrl: app.screeningMeetUrl }),
    ...(app.candidateNoShows === null
      ? {}
      : { candidateNoShows: app.candidateNoShows }),
    ...interviewOf(app, readsScreening(ctx.auth, app.maxStageReached)),
    ...(readsScreening(ctx.auth, app.maxStageReached)
      ? { screening: screeningOf(app) }
      : {}),
  };
}
