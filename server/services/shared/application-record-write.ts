import { and, or } from 'drizzle-orm';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../../lib/idempotency';
import type { ApplicationDto } from '../../../lib/schemas/application';
import { hasAnyGrant, requirePermission } from '../../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  type ApplicationWritePermission,
} from '../../authz/candidate-scope';
import type { Stage } from '../../authz/types';
import { rateLimitSecret } from '../../config/runtime';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { emitChange, type ChangeDraft } from '../../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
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
  type ApplicationTransitionColumns,
  type LockedApplication,
} from '../../repositories/application-transition';
import { claimIdempotencyKey } from '../../repositories/idempotency';
import { liveApplicationWhere } from '../../repositories/polygraph';
import { moveStageCount } from '../../repositories/vacancy-stage-count';
import { keyedRequestHash } from '../../security/idempotency';
import { stageRank } from '../application-transition';
import { toApplicationDto } from './application-dto';
import { consumeCandidateWriteLimit } from './candidate-write';
import { lockAuthors } from './lock-authors';
import { syncBonusParts } from './sync-bonus-parts';

export interface ApplicationRecordStep {
  readonly tx: DbExecutor;
  readonly authors: Awaited<ReturnType<typeof lockAuthors>>;
  readonly locked: LockedApplication;
  readonly vacancy: NonNullable<
    Awaited<ReturnType<typeof lockVacancyForTransition>>
  >;
  readonly at: RequestContext;
  readonly now: Date;
  readonly subjectRefs: {
    readonly verticalId: string;
    readonly vacancyId: string;
    readonly candidateId: string;
    readonly applicationId: string;
  };
}

export interface ApplicationRecordChange {
  readonly to: Stage;
  readonly columns: ApplicationTransitionColumns;
  readonly changeKind: ChangeDraft['kind'];
  readonly record: (applied: { readonly version: number }) => Promise<void>;
}

export async function writeApplicationRecord(
  ctx: RequestContext,
  rawId: string,
  rawKey: string,
  definition: {
    readonly operation: string;
    readonly permissions: readonly ApplicationWritePermission[];
    readonly body: { readonly expectedVersion: number };
    readonly otherUserIds?: readonly string[];
    readonly vacancyLock?: Parameters<typeof lockVacancyForTransition>[2];
    readonly write: (
      step: ApplicationRecordStep,
    ) => Promise<ApplicationRecordChange>;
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
    const vacancy = await lockVacancyForTransition(
      tx,
      refs.vacancyId,
      definition.vacancyLock,
    );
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
    const { expectedVersion } = definition.body;
    if (locked.version !== expectedVersion)
      throw new ConflictError('STALE_STATE');
    const now = ctx.clock.now();
    const at: RequestContext = { ...ctx, clock: { now: () => now } };
    const change = await definition.write({
      tx,
      authors,
      locked,
      vacancy,
      at,
      now,
      subjectRefs: {
        verticalId: locked.verticalId,
        vacancyId: locked.vacancyId,
        candidateId: locked.candidateId,
        applicationId: locked.id,
      },
    });

    const { to } = change;
    const applied = await transitionApplicationRow(tx, {
      id: locked.id,
      expectedVersion,
      from: locked.stage,
      to,
      maxStageReached: Math.max(locked.maxStageReached, stageRank(to)),
      columns: change.columns,
      now,
    });
    if (!applied) throw new ConflictError('STALE_STATE');
    await moveStageCount(tx, locked.vacancyId, locked.stage, to);
    await touchCandidateActivity(tx, locked.candidateId, now);
    await change.record(applied);
    await syncBonusParts(tx, at, locked.id);
    await emitChange(tx, at, {
      entityType: 'application',
      entityId: locked.id,
      kind: change.changeKind,
      topic: { verticalId: locked.verticalId },
    });
    return toApplicationDto(applied);
  });
}
