import { and, or } from 'drizzle-orm';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../../lib/idempotency';
import type { ApplicationDto } from '../../../lib/schemas/application';
import { writeAudit } from '../../audit';
import { hasAnyGrant, requirePermission } from '../../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  type ApplicationWritePermission,
} from '../../authz/candidate-scope';
import { rateLimitSecret } from '../../config/runtime';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import {
  polygraphPlan,
  type PolygraphCommand,
  type PolygraphRefusal,
} from '../../domain/polygraph/plan';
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
  lockApplicationForTransition,
  transitionApplicationRow,
  type LockedApplication,
} from '../../repositories/application-transition';
import { claimIdempotencyKey } from '../../repositories/idempotency';
import {
  liveApplicationWhere,
  lockLatestAttempt,
  type LockedAttempt,
} from '../../repositories/polygraph';
import { keyedRequestHash } from '../../security/idempotency';
import { toApplicationDto } from './application-dto';
import { consumeCandidateWriteLimit } from './candidate-write';
import { lockAuthors } from './lock-authors';

export type PolygraphOperation =
  | 'polygraph.assign'
  | 'polygraph.schedule'
  | 'polygraph.no_show'
  | 'polygraph.result';

export interface PolygraphStep {
  readonly tx: DbExecutor;
  readonly authors: Awaited<ReturnType<typeof lockAuthors>>;
  readonly locked: LockedApplication;
  readonly attempt: LockedAttempt;
  readonly now: Date;
  readonly plan: (command: PolygraphCommand) => PolygraphPlanned;
}

type PolygraphPlanned = Extract<ReturnType<typeof polygraphPlan>, { ok: true }>;

type PolygraphEventType = Extract<
  EventDraft['type'],
  | 'polygraph.assigned'
  | 'polygraph.scheduled'
  | 'polygraph.rescheduled'
  | 'polygraph.no_show'
  | 'polygraph.result_recorded'
>;

export type PolygraphWritten = {
  [T in PolygraphEventType]: {
    readonly type: T;
    readonly payload: EventDraft<T>['payload'];
    readonly fields: readonly string[];
    readonly revisionNo?: number;
  };
}[PolygraphEventType];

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
    if (!locked) throw new NotFoundError();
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
    const now = ctx.clock.now();
    const written = await definition.apply({
      tx,
      authors,
      locked,
      attempt,
      now,
      plan: (command) => {
        const planned = polygraphPlan(
          { ...attempt, result: null },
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

    const applied = await transitionApplicationRow(tx, {
      id: locked.id,
      expectedVersion,
      from: locked.stage,
      to: locked.stage,
      maxStageReached: locked.maxStageReached,
      columns: {},
      now,
    });
    if (!applied) throw new ConflictError('STALE_STATE');
    await touchCandidateActivity(tx, locked.candidateId, now);
    const at: RequestContext = { ...ctx, clock: { now: () => now } };
    await appendEvent(tx, at, {
      type: written.type,
      subjectType: 'polygraph',
      subjectId: attempt.id,
      verticalId: locked.verticalId,
      vacancyId: locked.vacancyId,
      candidateId: locked.candidateId,
      applicationId: locked.id,
      payload: written.payload,
    });
    await writeAudit(tx, at, {
      action: written.type,
      entityType: 'polygraph',
      entityId: attempt.id,
      candidateId: locked.candidateId,
      details: {
        attemptNo: attempt.attemptNo,
        ...(written.revisionNo ? { revisionNo: written.revisionNo } : {}),
        fields: [...written.fields],
      },
    });
    await emitChange(tx, at, {
      entityType: 'application',
      entityId: locked.id,
      kind: 'polygraph_changed',
      topic: { verticalId: locked.verticalId },
    });
    return toApplicationDto(applied);
  });
}
