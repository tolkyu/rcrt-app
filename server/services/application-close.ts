import {
  idempotencyKeySchema,
  IDEMPOTENCY_TTL_MS,
} from '../../lib/idempotency';
import type {
  ApplicationDto,
  RejectApplicationInput,
  WithdrawApplicationInput,
} from '../../lib/schemas/application';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
} from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import {
  closeRefusal,
  rejectReasonRefusal,
} from '../domain/pipeline/close-application';
import {
  transitionFor,
  type CloseAction,
} from '../domain/pipeline/transitions';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  closeApplicationRow,
  findApplicationCandidateId,
  findReadableApplication,
  findRejectionReason,
  lockApplicationForClose,
  lockCandidateRow,
  touchCandidateActivity,
} from '../repositories/application';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  decrementStageCount,
  incrementStageCount,
} from '../repositories/vacancy-stage-count';
import { requestHash } from '../security/idempotency';
import { toApplicationDto } from './shared/application-dto';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

type CloseBody =
  | ({ readonly action: 'REJECT' } & RejectApplicationInput)
  | ({ readonly action: 'WITHDRAW' } & WithdrawApplicationInput);

const OPERATION = {
  REJECT: 'application.reject',
  WITHDRAW: 'application.withdraw',
} as const satisfies Record<CloseAction, string>;

async function closeApplication(
  ctx: RequestContext,
  applicationId: string,
  body: CloseBody,
  rawKey: string,
): Promise<ApplicationDto> {
  const transition = transitionFor(body.action, 'NEW');
  if (!transition) throw new InvalidTransitionError('INVALID_TRANSITION');
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, transition.permission)) throw new ForbiddenError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ applicationId, ...body });
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);

  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: OPERATION[body.action],
      key,
      requestHash: hash,
      resourceId: applicationId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    const { auth } = await lockAuthors(ctx, tx, []);
    const readable = applicationReadWhere(auth);
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const stored = await findReadableApplication(tx, readable, applicationId);
      if (!stored) throw new NotFoundError();
      return toApplicationDto(stored);
    }

    const candidateId = await findApplicationCandidateId(
      tx,
      readable,
      applicationId,
    );
    if (!candidateId) throw new NotFoundError();
    if (!(await lockCandidateRow(tx, candidateId))) throw new NotFoundError();
    const row = await lockApplicationForClose(tx, applicationId, {
      read: readable,
      write: applicationWriteWhere(auth, transition.permission),
    });
    if (!row) throw new NotFoundError();
    if (row.candidateId !== candidateId) throw new ConflictError('STALE_STATE');
    if (!row.canWrite) throw new ForbiddenError();

    if (body.action === 'REJECT') {
      const reason = await findRejectionReason(tx, body.reasonCode);
      const refused = rejectReasonRefusal(
        {
          exists: reason !== null,
          active: reason?.isActive ?? false,
          requiresComment: reason?.requiresComment ?? false,
        },
        body.comment,
      );
      if (refused) throw new ValidationError([refused]);
    }
    const refusal = closeRefusal({
      storedVersion: row.version,
      expectedVersion: body.expectedVersion,
      stage: row.stage,
    });
    if (refusal === 'STALE_STATE') throw new ConflictError('STALE_STATE');
    if (refusal) throw new InvalidTransitionError(refusal);

    const reasonCode = body.action === 'REJECT' ? body.reasonCode : null;
    const closed = await closeApplicationRow(tx, {
      id: row.id,
      expectedVersion: body.expectedVersion,
      stage: transition.to,
      reasonCode,
      closedBy: ctx.auth.userId,
      now,
    });
    if (!closed) throw new ConflictError('STALE_STATE');
    await touchCandidateActivity(tx, closed.candidateId, now);
    await decrementStageCount(tx, closed.vacancyId, 'NEW');
    await incrementStageCount(tx, closed.vacancyId, transition.to);
    await appendEvent(tx, ctx, {
      type: 'application.stage_changed',
      subjectType: 'application',
      subjectId: closed.id,
      verticalId: closed.verticalId,
      vacancyId: closed.vacancyId,
      candidateId: closed.candidateId,
      applicationId: closed.id,
      payload: {
        from: 'NEW',
        to: transition.to,
        ...(reasonCode ? { reasonCode } : {}),
      },
      pii: body.comment ? { comment: body.comment } : null,
    });
    await writeAudit(tx, ctx, {
      action: 'application.stage_changed',
      entityType: 'application',
      entityId: closed.id,
      candidateId: closed.candidateId,
      before: { stage: 'NEW', version: row.version },
      after: {
        stage: transition.to,
        version: closed.version,
        ...(reasonCode ? { reasonCode } : {}),
      },
    });
    return toApplicationDto(closed);
  });
}

export const rejectApplication = (
  ctx: RequestContext,
  applicationId: string,
  body: RejectApplicationInput,
  rawKey: string,
) =>
  closeApplication(ctx, applicationId, { action: 'REJECT', ...body }, rawKey);

export const withdrawApplication = (
  ctx: RequestContext,
  applicationId: string,
  body: WithdrawApplicationInput,
  rawKey: string,
) =>
  closeApplication(ctx, applicationId, { action: 'WITHDRAW', ...body }, rawKey);
