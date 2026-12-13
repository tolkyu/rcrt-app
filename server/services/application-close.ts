import {
  idempotencyKeySchema,
  IDEMPOTENCY_TTL_MS,
} from '../../lib/idempotency';
import type {
  ApplicationDto,
  RejectApplicationInput,
  WithdrawApplicationInput,
} from '../../lib/schemas/application';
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
  PIPELINE_TRANSITIONS,
  type CloseAction,
} from '../domain/pipeline/transitions';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  findApplicationCandidateId,
  findReadableApplication,
  findOfferedRejectionReason,
  lockApplicationForClose,
  lockCandidateRow,
} from '../repositories/application';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { requestHash } from '../security/idempotency';
import { toApplicationDto } from './shared/application-dto';
import { writeApplicationClose } from './shared/application-close-write';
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
  const transition = PIPELINE_TRANSITIONS[body.action];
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
      const reason = await findOfferedRejectionReason(tx, body.reasonCode);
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

    const closed = await writeApplicationClose(ctx, tx, {
      id: row.id,
      storedVersion: row.version,
      expectedVersion: body.expectedVersion,
      stage: transition.to,
      reasonCode: body.action === 'REJECT' ? body.reasonCode : null,
      comment: body.comment,
      now,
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
