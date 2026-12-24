import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type { DeleteCandidateInput } from '../../lib/schemas/candidate-delete';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidateDeleteScopes,
  deletedCandidateScopes,
} from '../authz/candidate-scope';
import {
  loadAuthContext,
  type RequestContext,
} from '../context/request-context';
import { appendEvent, emitCandidateChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findCandidateDeleteReplay,
  hasActiveApplication,
  lockCandidateForDelete,
  markCandidateDeleted,
} from '../repositories/candidate-delete';
import { cancelDeliveries } from '../repositories/notification-delivery';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { requestHash } from '../security/idempotency';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

const OPERATION = 'candidate.delete';

function requireDeleteAccess(auth: RequestContext['auth']) {
  requirePermission(auth, 'candidate.read');
  if (!hasAnyGrant(auth, 'candidate.delete')) {
    if (auth.mfaWithheld.has('candidate.delete'))
      throw new UnauthenticatedError('MFA_REQUIRED');
    throw new ForbiddenError();
  }
}

export async function deleteCandidate(
  request: RequestContext,
  rawId: string,
  body: DeleteCandidateInput,
  rawKey: string,
): Promise<{ id: string }> {
  requireDeleteAccess(request.auth);
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ candidateId: id, ...body });
  const refreshed = await loadAuthContext(
    request.db,
    request.identity,
    request.clock,
    { meta: { ...request, background: true } },
  );
  if (refreshed.userId !== request.auth.userId)
    throw new UnauthenticatedError();
  const ctx = { ...request, auth: refreshed };
  requireDeleteAccess(ctx.auth);
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);

  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: OPERATION,
      key,
      requestHash: hash,
      resourceId: id,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claim.replayed && claim.requestHash !== hash)
      throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
    const { auth } = await lockAuthors(ctx, tx, []);
    requireDeleteAccess(auth);

    if (claim.replayed) {
      const stored = await findCandidateDeleteReplay(tx, {
        candidateId: id,
        actorId: auth.userId,
        scopes: deletedCandidateScopes(auth),
      });
      if (!stored) throw new NotFoundError();
      if (!stored.canDelete) throw new ForbiddenError();
      return { id };
    }

    const scopes = candidateDeleteScopes(auth);
    const row = await lockCandidateForDelete(tx, id, scopes);
    if (!row) throw new NotFoundError();
    if (!row.canDelete) throw new ForbiddenError();
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (await hasActiveApplication(tx, id))
      throw new ConflictError('CANDIDATE_HAS_ACTIVE_APPLICATIONS');
    const deleted = await markCandidateDeleted(tx, {
      candidateId: id,
      expectedVersion: row.version,
      scope: scopes.delete,
      actorId: auth.userId,
      reason: body.reason,
      now,
    });
    if (!deleted) throw new ConflictError('STALE_STATE');

    const writeContext = { ...ctx, auth };
    await cancelDeliveries(tx, { candidateId: id }, now);
    await appendEvent(tx, writeContext, {
      type: 'candidate.deleted',
      subjectType: 'candidate',
      subjectId: id,
      verticalId: row.verticalId,
      candidateId: id,
      payload: {},
      pii: { reason: body.reason },
    });
    await writeAudit(tx, writeContext, {
      action: 'candidate.deleted',
      entityType: 'candidate',
      entityId: id,
      candidateId: id,
      before: { version: row.version },
      after: { deleted: true, reason: body.reason, version: row.version + 1 },
    });
    await emitCandidateChange(tx, writeContext, id, row.verticalId, 'updated');
    return { id };
  });
}
