import { and } from 'drizzle-orm';
import type {
  PolygraphPlanningRead,
  PolygraphRead,
} from '../../lib/schemas/polygraph-read';
import { can, requirePermission } from '../authz/can';
import {
  applicationDetailScopes,
  applicationReadWhere,
  candidateRowReadWhere,
  polygraphFileReadWhere,
} from '../authz/candidate-scope';
import type { PermissionCode } from '../authz/permissions';
import {
  STAGES,
  type ApplicationRef,
  type VerticalId,
  type UserId,
} from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { polygraphPlan, type PolygraphCommand } from '../domain/polygraph/plan';
import { polygraphState } from '../domain/polygraph/state';
import { NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findCardApplication,
  type CardApplicationRow,
} from '../repositories/candidate-card-application';
import { liveApplicationWhere } from '../repositories/polygraph';
import {
  neutralAttemptRowSchema,
  readPolygraphAttempts,
  type AttemptReadRow,
} from '../repositories/polygraph-read';

export function presentPolygraphStepper(
  ctx: RequestContext,
  text: string | null | undefined,
) {
  if (!text) return {};
  const row = neutralAttemptRowSchema.parse(JSON.parse(text));
  return {
    polygraph: {
      state: polygraphState(
        {
          status: row.status,
          scheduledAt: row.scheduledAt ? new Date(row.scheduledAt) : null,
        },
        ctx.clock,
        row.canReadReturn,
      ),
      scheduledAt: row.scheduledAt,
    },
  };
}

export function presentPolygraphAttempt(
  ctx: RequestContext,
  row: AttemptReadRow,
) {
  const {
    status,
    restricted,
    cancelledAt,
    locationId,
    rescheduledAt,
    ...fields
  } = row;
  void cancelledAt;
  void locationId;
  void rescheduledAt;
  const state = polygraphState(
    { status, scheduledAt: row.scheduledAt ? new Date(row.scheduledAt) : null },
    ctx.clock,
    restricted,
  );
  return restricted
    ? { ...fields, state, status }
    : {
        state,
        scheduledAt: row.scheduledAt,
        hrName: row.hrName,
        city: row.city,
        address: row.address,
        directions: row.directions,
        ...(['PASSED', 'FAILED', 'NOT_CONFIRMED'].includes(status) && row.result
          ? { result: row.result }
          : {}),
      };
}

type PlanningApplication = Pick<
  CardApplicationRow,
  | 'id'
  | 'verticalId'
  | 'owner'
  | 'sourcerId'
  | 'teamLeadId'
  | 'stage'
  | 'maxStageReached'
  | 'vacancyStatus'
  | 'vacancyDeleted'
>;

function applicationRef(app: PlanningApplication): ApplicationRef {
  return {
    type: 'application',
    id: app.id,
    verticalId: app.verticalId as VerticalId,
    ownerId: app.owner.id as UserId,
    sourcerId: app.sourcerId as UserId,
    teamLeadId: app.teamLeadId as UserId | null,
    stage: app.stage,
    maxStageReached: STAGES[Math.min(Math.max(app.maxStageReached, 1), 8) - 1]!,
    splitRecipientIds: [],
  };
}

function actions(
  ctx: RequestContext,
  app: CardApplicationRow,
  row: AttemptReadRow,
): PolygraphRead['actions'] {
  const ref = applicationRef(app);
  const latest = row.revisions?.at(-1);
  const now = ctx.clock.now();
  const commands: readonly [
    PolygraphRead['actions'][number],
    Extract<PermissionCode, `polygraph.${string}`>,
    PolygraphCommand,
  ][] = [
    ['ASSIGN', 'polygraph.assign', { type: 'assign', handover: false }],
    ['TAKE', 'polygraph.assign.self', { type: 'take' }],
    [
      'SCHEDULE',
      'polygraph.schedule',
      {
        type: 'schedule',
        scheduledAt: new Date(now.getTime() + 1),
        city: 'city',
        address: 'address',
      },
    ],
    [
      'NO_SHOW',
      'polygraph.no_show.record',
      { type: 'noShow', comment: 'comment' },
    ],
    [
      'RESULT',
      'polygraph.result.record',
      { type: 'result', comment: 'comment', hasFile: true },
    ],
    ['RETURN', 'polygraph.review', { type: 'return', comment: 'comment' }],
    ['CONFIRM', 'polygraph.review', { type: 'confirm' }],
    [
      'NOT_CONFIRM',
      'polygraph.review',
      { type: 'notConfirm', comment: 'comment' },
    ],
    ['RETAKE', 'polygraph.review', { type: 'retake', comment: 'comment' }],
    ['REJECT', 'polygraph.review', { type: 'reject', comment: 'comment' }],
  ];
  return commands.flatMap(([action, permission, command]) =>
    can(ctx.auth, permission, ref) &&
    polygraphPlan(
      {
        status: row.status,
        hrUserId: row.hrUserId ?? null,
        locationId: null,
        city: row.city,
        address: row.address,
        directions: row.directions,
        scheduledAt: row.scheduledAt ? new Date(row.scheduledAt) : null,
        cancelledAt: row.cancelledAt ? new Date(row.cancelledAt) : null,
        result: latest
          ? {
              outcome: latest.outcome,
              returnedAt: latest.returnedAt
                ? new Date(latest.returnedAt)
                : null,
            }
          : null,
      },
      command,
      {
        stage: app.stage,
        vacancyStatus: app.vacancyStatus,
        vacancyDeleted: app.vacancyDeleted,
      },
      { now: () => now },
    ).ok
      ? [action]
      : [],
  );
}

export function presentPolygraphPlanning(
  ctx: RequestContext,
  app: PlanningApplication,
  row: AttemptReadRow,
  available: PolygraphRead['actions'],
): Pick<PolygraphPlanningRead, 'schedule' | 'message' | 'cancellation'> {
  const schedule = available.includes('SCHEDULE')
    ? {
        locationId: row.locationId,
        city: row.city,
        address: row.address,
        scheduledAt: row.scheduledAt,
      }
    : undefined;
  const cancellation =
    app.stage === 'POLYGRAPH' &&
    !app.vacancyDeleted &&
    row.status === 'SCHEDULED' &&
    row.scheduledAt &&
    new Date(row.scheduledAt).getTime() > ctx.clock.now().getTime() &&
    can(ctx.auth, 'polygraph.message', applicationRef(app))
      ? { scheduledAt: row.scheduledAt }
      : undefined;
  const message =
    cancellation && app.vacancyStatus !== 'CANCELLED' && row.city && row.address
      ? {
          kind: row.rescheduledAt
            ? ('RESCHEDULED' as const)
            : ('INVITATION' as const),
          scheduledAt: cancellation.scheduledAt,
          city: row.city,
          address: row.address,
          directions: row.directions,
        }
      : undefined;
  return {
    ...(schedule ? { schedule } : {}),
    ...(message ? { message } : {}),
    ...(cancellation ? { cancellation } : {}),
  };
}

export async function readApplicationPolygraph(
  ctx: RequestContext,
  app: CardApplicationRow,
  includePlanning = false,
): Promise<PolygraphPlanningRead> {
  if (!app.polygraph) return { latest: null, actions: [] };
  const rows = await readPolygraphAttempts(
    ctx.db,
    app.id,
    and(applicationReadWhere(ctx.auth), liveApplicationWhere())!,
    polygraphFileReadWhere(ctx.auth),
    includePlanning,
  );
  const latest = rows[0];
  const available = latest ? actions(ctx, app, latest) : [];
  return {
    latest: latest ? presentPolygraphAttempt(ctx, latest) : null,
    ...(latest?.restricted
      ? { attempts: rows.map((row) => presentPolygraphAttempt(ctx, row)) }
      : {}),
    actions: available,
    ...(includePlanning && latest
      ? presentPolygraphPlanning(ctx, app, latest, available)
      : {}),
  };
}

export async function getApplicationPolygraph(
  ctx: RequestContext,
  rawId: string,
  includePlanning = false,
): Promise<PolygraphPlanningRead> {
  requirePermission(ctx.auth, 'application.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const app = await findCardApplication(
    ctx.db,
    id,
    applicationDetailScopes(ctx.auth),
    candidateRowReadWhere(ctx.auth),
  );
  if (!app || app.vacancyDeleted) throw new NotFoundError();
  return readApplicationPolygraph(ctx, app, includePlanning);
}
