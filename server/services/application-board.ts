import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  BOARD_COUNT_CAP,
  BOARD_PAGE_SIZE,
  type ApplicationBoard,
  type BoardQuery,
  type BoardColumnQuery,
  type BoardStage,
  type BoardColumn,
  type BoardCard,
} from '../../lib/schemas/application-board';
import { requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  offerFileReadWhere,
  polygraphFileReadWhere,
} from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import {
  type ApplicationState,
  type MachineContext,
} from '../domain/pipeline/machine';
import { polygraphState } from '../domain/polygraph/state';
import { runningProbation } from '../domain/probation/period';
import { readsScreening } from '../authz/application-screening';
import { stageOrdinal } from '../authz/types';
import { NotFoundError, ValidationError } from '../http/errors';
import {
  BOARD_WRITE_PERMISSIONS,
  readApplicationBoard,
  type BoardRow,
} from '../repositories/application-board';
import {
  openApplicationCursor,
  sealApplicationCursor,
} from '../security/candidate-cursor';
import {
  offeredOnBoard,
  releasedActions,
  releasedBlocked,
} from './shared/pipeline-release';
import { latestOfferState } from './shared/offer-state';

function cursorContext(
  ctx: RequestContext,
  query: BoardQuery,
  stage: BoardStage,
) {
  return {
    vacancyId: JSON.stringify([
      'board:v1',
      query.verticalId,
      query.vacancyId ?? null,
      query.mine,
      stage,
    ]),
    state: 'active' as const,
    auth: ctx.auth,
  };
}

const RECRUITING_SCOPES = new Set(['GLOBAL', 'VERTICAL', 'OWN']);

function presentOfferState(
  ctx: RequestContext,
  { status, validUntil, readsDrafts }: NonNullable<BoardRow['offer']>,
) {
  if (!status) return readsDrafts ? 'NONE' : 'PREPARING';
  return latestOfferState(ctx, { status, validUntil, readsDrafts });
}

function present(
  ctx: RequestContext,
  row: BoardRow,
  recruiting: boolean,
): BoardCard {
  const screening = readsScreening(ctx.auth, stageOrdinal(row.stage) + 1);
  const initials = (row.candidate.fullName ?? '')
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('');
  const state: ApplicationState = {
    stage: row.stage,
    version: row.version,
    vacancyStatus: row.vacancyStatus,
    teamLeadId: row.teamLeadId,
    vacancyTeamLeadId: row.vacancyTeamLeadId,
    tlDecision: row.tlDecision,
    meetUrl: row.meetUrl,
    interview: row.interview && {
      kind: 'TL_INTERVIEW',
      status: row.interview.status,
      scheduledAt: new Date(row.interview.scheduledAt),
      pending: row.interview.reschedule,
    },
    undo: null,
    systemRejection: false,
    activeInGroup: false,
    vacancyDeleted: false,
  };
  const machine: MachineContext = {
    actorId: ctx.auth.userId,
    permissions: new Set(row.permissions),
    clock: ctx.clock,
    undoPolicy: { deciderGraceMs: 2000, headRecruiterDays: 7 },
    canUndoClose: false,
  };
  const actions = releasedActions(state, machine).flatMap(
    ({ action, to, onBehalf }) =>
      offeredOnBoard(ctx.auth, action, row.stage)
        ? [{ action, to, onBehalf }]
        : [],
  );
  return {
    id: row.id,
    version: row.version,
    stage: row.stage,
    candidate: { ...row.candidate, initials },
    vacancy: row.vacancy,
    owner: row.owner,
    stageEnteredAt: row.stageEnteredAt,
    tlDecision: row.tlDecision,
    isOwner: row.owner.id === ctx.auth.userId,
    teamLeadName: recruiting ? row.teamLeadName : null,
    screeningAt: screening ? row.screeningAt : null,
    interview: row.interview,
    polygraph: row.polygraph && {
      state: polygraphState(
        {
          status: row.polygraph.status,
          scheduledAt: row.polygraph.scheduledAt
            ? new Date(row.polygraph.scheduledAt)
            : null,
        },
        ctx.clock,
        row.polygraph.canReadReturn,
      ),
      scheduledAt: row.polygraph.scheduledAt,
    },
    offerState: row.offer && { state: presentOfferState(ctx, row.offer) },
    blocked: releasedBlocked(state, machine).filter(({ action }) =>
      offeredOnBoard(ctx.auth, action, row.stage),
    ),
    actions,
    ...runningProbation(row.stage, row.probation, ctx.clock),
  };
}

async function list(
  ctx: RequestContext,
  query: BoardColumnQuery,
  stages: readonly BoardStage[],
): Promise<readonly BoardColumn[]> {
  requirePermission(ctx.auth, 'application.read');
  const grants = ctx.auth.grants.get('application.read') ?? [];
  const relevant = grants.filter(
    (grant) =>
      grant.scope.kind === 'GLOBAL' ||
      (grant.verticalIds !== 'ALL' &&
        grant.verticalIds.some((id) => id === query.verticalId)),
  );
  if (!relevant.length) throw new NotFoundError();
  const recruiting = relevant.some((grant) =>
    RECRUITING_SCOPES.has(grant.scope.kind),
  );
  const stage = stages[0];
  const secret = rateLimitSecret();
  const cursor =
    query.cursor && stage
      ? openApplicationCursor(
          query.cursor,
          cursorContext(ctx, query, stage),
          secret,
        )
      : null;
  if (query.cursor && !cursor)
    throw new ValidationError([{ path: 'query.cursor', code: 'custom' }]);
  const rows = await readApplicationBoard(ctx.db, {
    filters: query,
    stages,
    read: applicationReadWhere(ctx.auth),
    polygraphFileRead: polygraphFileReadWhere(ctx.auth),
    offerFileRead: offerFileReadWhere(ctx.auth),
    writes: new Map(
      BOARD_WRITE_PERMISSIONS.map((permission) => [
        permission,
        applicationWriteWhere(ctx.auth, permission),
      ]),
    ),
    userId: ctx.auth.userId,
    ownArms: relevant.every((grant) => grant.scope.kind === 'OWN'),
    cursor,
  });
  return rows.map((column) => {
    const page = column.items.slice(0, BOARD_PAGE_SIZE);
    const last = page.at(-1);
    return {
      stage: column.stage,
      count: Math.min(column.count, BOARD_COUNT_CAP),
      countCapped: column.count > BOARD_COUNT_CAP,
      items: page.map((row) => present(ctx, row, recruiting)),
      nextCursor:
        last && column.items.length > BOARD_PAGE_SIZE
          ? sealApplicationCursor(
              { id: last.id, lastActivityAt: last.stageEnteredAt },
              cursorContext(ctx, query, column.stage),
              secret,
            )
          : null,
    };
  });
}

export async function listApplicationBoard(
  ctx: RequestContext,
  query: BoardQuery,
): Promise<ApplicationBoard> {
  return { columns: [...(await list(ctx, query, ACTIVE_APPLICATION_STAGES))] };
}

export async function listBoardColumn(
  ctx: RequestContext,
  stage: BoardStage,
  query: BoardColumnQuery,
): Promise<BoardColumn> {
  const [column] = await list(ctx, query, [stage]);
  if (!column) throw new NotFoundError();
  return column;
}
