import { and, or } from 'drizzle-orm';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../../lib/idempotency';
import type { ApplicationDto } from '../../../lib/schemas/application';
import { writeAudit } from '../../audit';
import { can, hasAnyGrant, requirePermission } from '../../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  type ApplicationWritePermission,
} from '../../authz/candidate-scope';
import type { Stage } from '../../authz/types';
import { rateLimitSecret } from '../../config/runtime';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import {
  polygraphPlan,
  type PolygraphCommand,
  type PolygraphRefusal,
} from '../../domain/polygraph/plan';
import { activeStageOf } from '../../domain/pipeline/close-application';
import { appendEvent, emitChange, type EventDraft } from '../../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../../http/errors';
import { uuidOf } from '../../http/params';
import {
  findReadableApplication,
  lockCandidateRow,
  lockVacancyForTransition,
  touchCandidateActivity,
} from '../../repositories/application';
import {
  findApplicationRefs,
  findApplicationVersion,
  lockApplicationForTransition,
  transitionApplicationRow,
  type LockedApplication,
} from '../../repositories/application-transition';
import { claimIdempotencyKey } from '../../repositories/idempotency';
import {
  findLatestResult,
  liveApplicationWhere,
  lockLatestAttempt,
  type LatestResult,
  type LockedAttempt,
} from '../../repositories/polygraph';
import { moveStageCount } from '../../repositories/vacancy-stage-count';
import { keyedRequestHash } from '../../security/idempotency';
import {
  applicationRefOf,
  stageRank,
  UNDO_POLICY,
} from '../application-transition';
import { addressees } from './addressees';
import { toApplicationDto } from './application-dto';
import { consumeCandidateWriteLimit } from './candidate-write';
import { lockAuthors } from './lock-authors';
import { polygraphStagePlan } from './pipeline-release';

export type PolygraphOperation =
  | 'polygraph.assign'
  | 'polygraph.schedule'
  | 'polygraph.no_show'
  | 'polygraph.result'
  | 'polygraph.return'
  | 'polygraph.review'
  | 'polygraph.retake'
  | 'polygraph.reject';

export interface PolygraphStep {
  readonly tx: DbExecutor;
  readonly authors: Awaited<ReturnType<typeof lockAuthors>>;
  readonly locked: LockedApplication;
  readonly attempt: LockedAttempt;
  readonly result: LatestResult | null;
  readonly now: Date;
  readonly plan: (command: PolygraphCommand) => PolygraphPlanned;
}

type PolygraphStageAction = Parameters<typeof polygraphStagePlan>[1];

export interface PolygraphStageMove {
  readonly action: PolygraphStageAction;
  readonly reasonCode?: string;
  readonly comment?: string;
  readonly recipientIds: readonly (string | null)[];
}

type PolygraphPlanned = Extract<ReturnType<typeof polygraphPlan>, { ok: true }>;

type PolygraphEventType = Extract<
  EventDraft['type'],
  | 'polygraph.assigned'
  | 'polygraph.scheduled'
  | 'polygraph.rescheduled'
  | 'polygraph.no_show'
  | 'polygraph.result_recorded'
  | 'polygraph.result_returned'
  | 'polygraph.reviewed'
  | 'polygraph.retake_requested'
>;

type PolygraphTrail = {
  [T in PolygraphEventType]: {
    readonly type: T;
    readonly payload: EventDraft<T>['payload'];
    readonly fields: readonly string[];
    readonly revisionNo?: number;
    readonly attempt?: { readonly id: string; readonly attemptNo: number };
    readonly pii?: { readonly comment: string };
    readonly move?: PolygraphStageMove;
  };
}[PolygraphEventType];

export type PolygraphWritten =
  PolygraphTrail | { readonly type: null; readonly move: PolygraphStageMove };

function refuse(code: PolygraphRefusal): never {
  switch (code) {
    case 'INVALID_TRANSITION':
      throw new InvalidTransitionError(code);
    case 'TIME_IN_PAST':
      throw new ValidationError([
        { path: 'body.scheduledAt', code: 'time_in_past' },
      ]);
    case 'NOTHING_CHANGED':
      throw new ValidationError([
        { path: 'body.scheduledAt', code: 'nothing_changed' },
      ]);
    case 'FILE_REQUIRED':
      throw new ValidationError([
        { path: 'body.fileId', code: 'FILE_REQUIRED' },
      ]);
    case 'INPUT_REQUIRED':
      throw new Error(`Schema let through ${code}`);
    default:
      throw new ConflictError(code);
  }
}

export async function writePolygraph(
  ctx: RequestContext,
  rawId: string,
  rawKey: string,
  definition: {
    readonly operation: PolygraphOperation;
    readonly permissions: readonly ApplicationWritePermission[];
    readonly body: { readonly expectedVersion: number };
    readonly otherUserIds?: readonly string[];
    readonly apply: (step: PolygraphStep) => Promise<PolygraphWritten>;
  },
): Promise<ApplicationDto> {
  requirePermission(ctx.auth, 'application.read');
  if (!definition.permissions.some((code) => hasAnyGrant(ctx.auth, code)))
    throw new ForbiddenError();
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = keyedRequestHash(
    { applicationId, ...definition.body },
    rateLimitSecret(),
  );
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
    const authors = await lockAuthors(ctx, tx, definition.otherUserIds ?? []);
    const { auth } = authors;
    const read = and(applicationReadWhere(auth), liveApplicationWhere())!;
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const stored = await findReadableApplication(tx, read, applicationId);
      if (!stored) throw new NotFoundError();
      return toApplicationDto(stored);
    }

    const refs = await findApplicationRefs(tx, read, applicationId);
    if (!refs) throw new NotFoundError();
    if (!(await lockCandidateRow(tx, refs.candidateId)))
      throw new NotFoundError();
    const vacancy = await lockVacancyForTransition(tx, refs.vacancyId);
    if (!vacancy) throw new NotFoundError();
    const locked = await lockApplicationForTransition(tx, applicationId, {
      read,
      write: or(
        ...definition.permissions.map((code) =>
          applicationWriteWhere(auth, code),
        ),
      )!,
    });
    if (!locked) {
      const version = await findApplicationVersion(tx, applicationId);
      if (version !== null && version !== definition.body.expectedVersion)
        throw new ConflictError('STALE_STATE');
      throw new NotFoundError();
    }
    if (
      locked.candidateId !== refs.candidateId ||
      locked.vacancyId !== refs.vacancyId
    )
      throw new ConflictError('STALE_STATE');
    if (!locked.canWrite) throw new ForbiddenError();
    const attempt = await lockLatestAttempt(tx, applicationId);
    const { expectedVersion } = definition.body;
    if (locked.version !== expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (!attempt) throw new InvalidTransitionError('INVALID_TRANSITION');
    const result =
      attempt.status === 'PENDING_REVIEW' ||
      attempt.status === 'RESULT_RETURNED'
        ? await findLatestResult(tx, attempt.id)
        : null;
    const now = ctx.clock.now();
    const written = await definition.apply({
      tx,
      authors,
      locked,
      attempt,
      result,
      now,
      plan: (command) => {
        const planned = polygraphPlan(
          { ...attempt, result },
          command,
          {
            stage: locked.stage,
            vacancyStatus: vacancy.status,
            vacancyDeleted: vacancy.deleted,
          },
          { now: () => now },
        );
        return planned.ok ? planned : refuse(planned.code);
      },
    });

    const at: RequestContext = { ...ctx, clock: { now: () => now } };
    const { move } = written;
    let to: Stage = locked.stage;
    if (move) {
      const planned = polygraphStagePlan(
        {
          stage: locked.stage,
          version: locked.version,
          vacancyStatus: vacancy.status,
          vacancyDeleted: vacancy.deleted,
          teamLeadId: locked.teamLeadId,
          vacancyTeamLeadId: vacancy.teamLeadId,
          tlDecision: locked.tlDecision,
          meetUrl: null,
          undo: null,
          systemRejection: false,
          activeInGroup: false,
          polygraph: {
            status: attempt.status,
            outcome: result?.outcome ?? null,
          },
        },
        move.action,
        {
          actorId: auth.userId,
          permissions: new Set(
            can(auth, 'polygraph.review', applicationRefOf(locked))
              ? (['polygraph.review'] as const)
              : [],
          ),
          clock: at.clock,
          undoPolicy: UNDO_POLICY,
          canUndoClose: false,
        },
        expectedVersion,
      );
      if (!planned.ok) {
        if (planned.code === 'FORBIDDEN') throw new ForbiddenError();
        refuse(
          planned.code === 'VACANCY_ON_HOLD' ||
            planned.code === 'VACANCY_NOT_OPEN'
            ? planned.code
            : 'INVALID_TRANSITION',
        );
      }
      to = planned.to;
    }

    const applied = await transitionApplicationRow(tx, {
      id: locked.id,
      expectedVersion,
      from: locked.stage,
      to,
      maxStageReached: Math.max(locked.maxStageReached, stageRank(to)),
      columns:
        to === 'REJECTED'
          ? {
              closedFromStage: activeStageOf(locked.stage),
              closedAt: now,
              closedBy: auth.userId,
              closedReasonCode: move?.reasonCode ?? null,
            }
          : {},
      now,
    });
    if (!applied) throw new ConflictError('STALE_STATE');
    await moveStageCount(tx, locked.vacancyId, locked.stage, to);
    await touchCandidateActivity(tx, locked.candidateId, now);
    const subjectRefs = {
      verticalId: locked.verticalId,
      vacancyId: locked.vacancyId,
      candidateId: locked.candidateId,
      applicationId: locked.id,
    };
    if (written.type) {
      const subject = written.attempt ?? attempt;
      await appendEvent(tx, at, {
        type: written.type,
        subjectType: 'polygraph',
        subjectId: subject.id,
        ...subjectRefs,
        payload: written.payload,
        pii: written.pii ?? null,
      });
      await writeAudit(tx, at, {
        action: written.type,
        entityType: 'polygraph',
        entityId: subject.id,
        candidateId: locked.candidateId,
        details: {
          attemptNo: subject.attemptNo,
          ...(written.revisionNo ? { revisionNo: written.revisionNo } : {}),
          fields: [...written.fields],
        },
      });
    }
    if (move) {
      const facts = {
        via: 'POLYGRAPH_REVIEW' as const,
        ...(move.reasonCode ? { reasonCode: move.reasonCode } : {}),
      };
      await appendEvent(tx, at, {
        type: 'application.stage_changed',
        subjectType: 'application',
        subjectId: locked.id,
        ...subjectRefs,
        payload: {
          from: locked.stage,
          to,
          ...facts,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId: auth.userId,
            userIds: move.recipientIds,
          })),
        },
        pii: move.comment ? { comment: move.comment } : null,
      });
      await writeAudit(tx, at, {
        action: 'application.stage_changed',
        entityType: 'application',
        entityId: locked.id,
        candidateId: locked.candidateId,
        before: { stage: locked.stage, version: locked.version },
        after: { stage: to, version: applied.version, ...facts },
      });
    }
    await emitChange(tx, at, {
      entityType: 'application',
      entityId: locked.id,
      kind: move ? 'stage_changed' : 'polygraph_changed',
      topic: { verticalId: locked.verticalId },
    });
    return toApplicationDto(applied);
  });
}
