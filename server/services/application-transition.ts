import { and, or, type SQL } from 'drizzle-orm';
import { APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  idempotencyKeySchema,
  IDEMPOTENCY_TTL_MS,
} from '../../lib/idempotency';
import type { ApplicationDto } from '../../lib/schemas/application';
import { writeAudit } from '../audit';
import { can, hasAnyGrant, requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import {
  applicationReadWhere,
  applicationWriteWhere,
  type ApplicationWritePermission,
} from '../authz/candidate-scope';
import {
  STAGES,
  type Stage,
  type UserId,
  type VerticalId,
} from '../authz/types';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { forceTeamLeadId } from '../domain/pipeline/force-move';
import {
  type ApplicationState,
  type PipelineCall,
  type TransitionPlan,
} from '../domain/pipeline/machine';
import type { PipelinePermission } from '../domain/pipeline/transitions';
import { appendEvent, emitChange, type STAGE_CHANGE_VIA } from '../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  findReadableApplication,
  lockCandidateRow,
  lockVacancyForTransition,
  touchCandidateActivity,
} from '../repositories/application';
import {
  findApplicationRefs,
  lockApplicationForTransition,
  transitionApplicationRow,
  type ApplicationTransitionColumns,
  type LockedApplication,
} from '../repositories/application-transition';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { liveCandidateWhere } from '../repositories/polygraph';
import { moveStageCount } from '../repositories/vacancy-stage-count';
import { requestHash } from '../security/idempotency';
import { toApplicationDto } from './shared/application-dto';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { cancelOpenAttempt } from './shared/polygraph-attempts';
import { exitOffers } from './shared/offer-exit';
import { addressees, stageAddressees } from './shared/addressees';
import { releasedPlan } from './shared/pipeline-release';
import { lockAuthors } from './shared/lock-authors';
import { syncBonusParts } from './shared/sync-bonus-parts';

export const UNDO_POLICY = {
  deciderGraceMs: 2000,
  headRecruiterDays: 7,
} as const;

export interface TransitionVacancy {
  readonly status: ApplicationState['vacancyStatus'];
  readonly teamLeadId: string | null;
  readonly deleted: boolean;
}

export interface TransitionStep<P> {
  readonly locked: LockedApplication;
  readonly vacancy: TransitionVacancy;
  readonly prepared: P;
  readonly to: Stage;
  readonly now: Date;
  readonly undo: Extract<TransitionPlan, { ok: true }>['undo'];
  readonly isEligibleHr: (userId: string) => boolean;
}

export interface TransitionPreparation {
  readonly state: Partial<ApplicationState>;
}

export interface TransitionDetails {
  readonly reasonCode?: string;
  readonly teamLeadId?: string | null;
  readonly onBehalf?: boolean;
  readonly window?: '5S' | '7D';
  readonly comment?: string;
}

export interface InPlaceAudit {
  readonly action:
    | 'application.tl_accepted'
    | 'application.interview_updated'
    | 'application.interview_details_updated'
    | 'application.no_show'
    | 'application.reschedule_requested'
    | 'application.reschedule_answered';
  readonly changeKind?: 'interview_changed';
}

export interface TransitionJudgement<P> {
  readonly locked: LockedApplication;
  readonly vacancy: TransitionVacancy;
  readonly prepared: P;
  readonly now: Date;
}

export type TransitionVerdict =
  | { readonly ok: true; readonly to: Stage; readonly undo: null }
  | { readonly ok: false; readonly code: TransitionRefusalCode };

type TransitionRefusalCode =
  Extract<TransitionPlan, { ok: false }>['code'] | 'POLYGRAPH_MANDATORY';

export type TransitionDefinition<
  B extends { readonly expectedVersion: number },
  P extends TransitionPreparation,
> = TransitionSteps<B, P> &
  (
    | {
        readonly action:
          Extract<PipelineCall, string> | ((prepared: P) => PipelineCall);
        readonly judge?: never;
        readonly event?: never;
      }
    | {
        readonly action?: never;
        readonly judge: (facts: TransitionJudgement<P>) => TransitionVerdict;
        readonly event: 'application.force_moved';
      }
  );

interface TransitionSteps<
  B extends { readonly expectedVersion: number },
  P extends TransitionPreparation,
> {
  readonly operation: string;
  readonly permissions: readonly [
    ApplicationWritePermission,
    ...ApplicationWritePermission[],
  ];
  readonly via: (typeof STAGE_CHANGE_VIA)[number] | null;
  readonly canUndoClose?: (grants: ReadonlySet<PipelinePermission>) => boolean;
  readonly recomputesMaxStage?: boolean;
  readonly pastTimePath?: 'body.slots';
  readonly writeWhere?: (auth: AuthContext) => SQL;
  readonly parties?: (
    tx: DbExecutor,
    applicationId: string,
  ) => Promise<readonly (string | null)[]>;
  readonly grants?: (
    auth: AuthContext,
    locked: LockedApplication,
  ) => ReadonlySet<PipelinePermission>;
  readonly inPlaceAudit?: InPlaceAudit | ((prepared: P) => InPlaceAudit);
  readonly body: B;
  readonly prepare: (
    tx: DbExecutor,
    locked: LockedApplication,
    now: Date,
  ) => Promise<P>;
  readonly columns: (step: TransitionStep<P>) => ApplicationTransitionColumns;
  readonly details?: (step: TransitionStep<P>) => TransitionDetails;
  readonly afterWrite?: (
    tx: DbExecutor,
    ctx: RequestContext,
    step: TransitionStep<P>,
  ) => Promise<void>;
}

function refuse(
  code: TransitionRefusalCode,
  pastTimePath = 'body.scheduledAt',
): never {
  if (code === 'FORBIDDEN') throw new ForbiddenError();
  if (code === 'INVALID_TRANSITION') throw new InvalidTransitionError(code);
  if (code === 'TIME_IN_PAST')
    throw new ValidationError([{ path: pastTimePath, code: 'time_in_past' }]);
  throw new ConflictError(code);
}

export const applicationRefOf = (locked: LockedApplication) =>
  ({
    type: 'application' as const,
    id: locked.id,
    verticalId: locked.verticalId as VerticalId,
    stage: locked.stage,
    maxStageReached: STAGES[locked.maxStageReached - 1]!,
    ownerId: locked.ownerId as UserId,
    sourcerId: locked.sourcerId as UserId,
    teamLeadId: locked.teamLeadId as UserId | null,
  }) as const;

const PROGRESS_STAGES = 8;

export const stageRank = (stage: Stage) => {
  const index = APPLICATION_STAGES.indexOf(stage);
  return index < PROGRESS_STAGES ? index + 1 : 0;
};

export async function applyTransition<
  B extends { readonly expectedVersion: number },
  P extends TransitionPreparation,
>(
  ctx: RequestContext,
  applicationId: string,
  rawKey: string,
  definition: TransitionDefinition<B, P>,
): Promise<ApplicationDto> {
  requirePermission(ctx.auth, 'application.read');
  if (!definition.permissions.some((code) => hasAnyGrant(ctx.auth, code)))
    throw new ForbiddenError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ applicationId, ...definition.body });
  const requested = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, requested);

  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: definition.operation,
      key,
      requestHash: hash,
      resourceId: applicationId,
      now: requested,
      expiredBefore: new Date(requested.getTime() - IDEMPOTENCY_TTL_MS),
    });
    const parties = claim.replayed
      ? []
      : ((await definition.parties?.(tx, applicationId)) ?? []);
    const { auth, isEligiblePolygraphHr } = await lockAuthors(
      ctx,
      tx,
      parties.filter((id) => id !== null),
    );
    const readable = and(applicationReadWhere(auth), liveCandidateWhere())!;
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const stored = await findReadableApplication(tx, readable, applicationId);
      if (!stored) throw new NotFoundError();
      return toApplicationDto(stored);
    }

    const refs = await findApplicationRefs(tx, readable, applicationId);
    if (!refs) throw new NotFoundError();
    if (!(await lockCandidateRow(tx, refs.candidateId)))
      throw new NotFoundError();
    const vacancy = await lockVacancyForTransition(tx, refs.vacancyId);
    if (!vacancy) throw new NotFoundError();
    const locked = await lockApplicationForTransition(tx, applicationId, {
      read: readable,
      write:
        definition.writeWhere?.(auth) ??
        or(
          ...definition.permissions.map((code) =>
            applicationWriteWhere(auth, code),
          ),
        )!,
    });
    if (!locked) throw new NotFoundError();
    if (
      locked.candidateId !== refs.candidateId ||
      locked.vacancyId !== refs.vacancyId
    )
      throw new ConflictError('STALE_STATE');
    const stale = locked.version !== definition.body.expectedVersion;
    if (!locked.canWrite)
      throw stale ? new ConflictError('STALE_STATE') : new ForbiddenError();
    const now = ctx.clock.now();
    const judgedAt = definition.action === 'UNDO_REJECT' ? requested : now;
    const grants =
      definition.grants?.(auth, locked) ??
      new Set(
        definition.permissions.filter((code) =>
          can(auth, code, applicationRefOf(locked)),
        ),
      );

    const prepared = await definition.prepare(tx, locked, now);
    const released = (action: Exclude<typeof definition.action, undefined>) =>
      releasedPlan(
        {
          stage: locked.stage,
          version: locked.version,
          vacancyStatus: vacancy.status,
          teamLeadId: locked.teamLeadId,
          vacancyTeamLeadId: vacancy.teamLeadId,
          tlDecision: locked.tlDecision,
          meetUrl: null,
          undo: null,
          systemRejection: false,
          activeInGroup: false,
          vacancyDeleted: vacancy.deleted,
          ...prepared.state,
        },
        typeof action === 'function' ? action(prepared) : action,
        {
          actorId: ctx.auth.userId,
          permissions: grants,
          clock: { now: () => judgedAt },
          undoPolicy: UNDO_POLICY,
          canUndoClose: definition.canUndoClose?.(grants) ?? false,
        },
        definition.body.expectedVersion,
      );
    const planned = definition.judge
      ? stale
        ? ({ ok: false, code: 'STALE_STATE' } as const)
        : definition.judge({ locked, vacancy, prepared, now })
      : released(definition.action);
    if (!planned.ok)
      refuse(
        stale && planned.code === 'FORBIDDEN' ? 'STALE_STATE' : planned.code,
        definition.pastTimePath,
      );
    const to = planned.to;
    const step: TransitionStep<P> = {
      locked,
      vacancy,
      prepared,
      to,
      now,
      undo: planned.undo,
      isEligibleHr: (userId) =>
        isEligiblePolygraphHr(userId, locked.verticalId as VerticalId),
    };

    const applied = await transitionApplicationRow(tx, {
      id: locked.id,
      expectedVersion: definition.body.expectedVersion,
      from: locked.stage,
      to,
      maxStageReached: definition.recomputesMaxStage
        ? stageRank(to)
        : Math.max(locked.maxStageReached, stageRank(to)),
      columns: definition.columns(step),
      now,
    });
    if (!applied) throw new ConflictError('STALE_STATE');
    await moveStageCount(tx, locked.vacancyId, locked.stage, to);
    await touchCandidateActivity(tx, locked.candidateId, now);
    const { comment, reasonCode, onBehalf, window, teamLeadId } =
      definition.details?.(step) ?? {};
    const facts = {
      ...(definition.via ? { via: definition.via } : {}),
      ...(reasonCode === undefined ? {} : { reasonCode }),
      ...(onBehalf === undefined ? {} : { onBehalf }),
      ...(window === undefined ? {} : { window }),
    };
    const stageChanged = to !== locked.stage;
    const forced = definition.event === 'application.force_moved';
    const cancelled =
      stageChanged && locked.stage === 'POLYGRAPH'
        ? await cancelOpenAttempt(tx, ctx, locked, now)
        : null;
    if (
      locked.stage === 'OFFER' &&
      (to === 'REJECTED' || to === 'WITHDRAWN' || to === 'POLYGRAPH')
    )
      await exitOffers(tx, ctx, locked, to, now);
    const subject = {
      subjectType: 'application',
      subjectId: locked.id,
      verticalId: locked.verticalId,
      vacancyId: locked.vacancyId,
      candidateId: locked.candidateId,
      applicationId: locked.id,
    } as const;
    if (forced) {
      const recipients = await addressees(tx, {
        verticalId: locked.verticalId,
        actorId: ctx.auth.userId,
        userIds: [
          locked.ownerId,
          forceTeamLeadId(locked.stage, {
            application: locked.teamLeadId,
            vacancy: vacancy.teamLeadId,
          }),
          cancelled?.status === 'SCHEDULED' ? cancelled.hrUserId : null,
        ],
      });
      await appendEvent(tx, ctx, {
        type: 'application.force_moved',
        ...subject,
        payload: { from: locked.stage, to, ...recipients },
        pii: comment ? { comment } : null,
        forced,
      });
    } else if (stageChanged) {
      const recipients = await stageAddressees(tx, {
        via: definition.via,
        from: locked.stage,
        to,
        verticalId: locked.verticalId,
        actorId: ctx.auth.userId,
        ownerId: locked.ownerId,
        teamLeadId: locked.teamLeadId,
        submittedToId: vacancy.teamLeadId,
        onBehalf: onBehalf ?? false,
        cancelledHrId: cancelled?.hrUserId ?? null,
      });
      await appendEvent(tx, ctx, {
        type: 'application.stage_changed',
        ...subject,
        payload: {
          from: locked.stage,
          to,
          ...facts,
          ...(teamLeadId ? { teamLeadId } : {}),
          ...recipients,
        },
        pii: comment ? { comment } : null,
      });
    }
    await definition.afterWrite?.(tx, ctx, step);
    if (stageChanged) await syncBonusParts(tx, ctx, locked.id);
    const audit = forced
      ? ({ action: 'application.force_moved' } as const)
      : stageChanged
        ? ({ action: 'application.stage_changed' } as const)
        : typeof definition.inPlaceAudit === 'function'
          ? definition.inPlaceAudit(prepared)
          : definition.inPlaceAudit;
    if (!audit) throw new Error('IN_PLACE_TRANSITION_WITHOUT_AUDIT');
    await writeAudit(tx, ctx, {
      action: audit.action,
      forced,
      entityType: 'application',
      entityId: locked.id,
      candidateId: locked.candidateId,
      before: { stage: locked.stage, version: locked.version },
      after: { stage: to, version: applied.version, ...facts },
    });
    await emitChange(tx, ctx, {
      entityType: 'application',
      entityId: locked.id,
      kind: ('changeKind' in audit && audit.changeKind) || 'stage_changed',
      topic: { verticalId: locked.verticalId },
    });
    return toApplicationDto(applied);
  });
}
