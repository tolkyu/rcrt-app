import { z } from 'zod';
import {
  APPLICATION_ACTIONS,
  type ApplicationActionCode,
} from '../../lib/application-actions';
import { kyivDate } from '../../lib/kyiv-date';
import type { CandidateCardApplication } from '../../lib/schemas/candidate-card';
import { readsScreening } from '../authz/application-screening';
import type { RequestContext } from '../context/request-context';
import {
  type ApplicationState,
  type MachineContext,
} from '../domain/pipeline/machine';
import type { PipelinePermission } from '../domain/pipeline/transitions';
import { logger } from '../observability/logger';
import type { CardApplicationRow } from '../repositories/candidate-card-application';
import { UNDO_POLICY } from './application-transition';
import {
  offersReject,
  releasedActions,
  releasedBlocked,
} from './shared/pipeline-release';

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
  | 'teamLeadName'
  | 'verticalId'
  | 'meetLinkStored'
  | 'candidateNoShows'
  | 'decidedAt'
>;

const LISTING_MEET_URL = 'listing';

const screeningData = z.object({
  screeningNotes: z.string(),
  tlSummary: z.string(),
});

const isCardAction = (action: string): action is ApplicationActionCode =>
  (APPLICATION_ACTIONS as readonly string[]).includes(action);

function stateOf(app: CardApplicationRow): ApplicationState {
  return {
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

function machineOf(
  ctx: RequestContext,
  app: CardApplicationRow,
): MachineContext {
  const atPolygraph = app.stage === 'POLYGRAPH';
  const held: readonly [boolean, PipelinePermission][] = [
    [app.can.moveInWork, 'application.move.in_work'],
    [app.can.moveSubmitted, 'application.move.submitted_to_tl'],
    [app.can.tlDecision, 'application.tl_decision'],
    [app.can.tlOnBehalf, 'application.tl_decision.on_behalf'],
    [
      app.can.moveBack,
      atPolygraph
        ? 'application.move_back.hr'
        : 'application.move_back.recruiting',
    ],
    [app.can.undoReject, 'application.reject.undo'],
    [
      app.canReject,
      atPolygraph ? 'application.reject.hr' : 'application.reject.recruiting',
    ],
    [app.can.interviewReject, 'application.interview.reject'],
    [app.can.moveTlInterview, 'application.move.tl_interview'],
    [app.can.interviewManage, 'application.interview.manage'],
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
      isCardAction(action) &&
      (action !== 'REJECT' || offersReject(ctx.auth, app.stage))
        ? [{ action, to, onBehalf, undoWindow: undo?.window ?? null }]
        : [],
  );
  return {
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
    verticalId: app.verticalId,
    ...(app.screeningAt === null ? {} : { screeningAt: app.screeningAt }),
    ...(app.interviewAt === null ? {} : { interviewAt: app.interviewAt }),
    ...(app.candidateNoShows === null
      ? {}
      : { candidateNoShows: app.candidateNoShows }),
    ...(readsScreening(ctx.auth, app.maxStageReached)
      ? { screening: screeningOf(app) }
      : {}),
  };
}
