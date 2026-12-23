import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type {
  CandidateTransferOptions,
  CandidateTransferred,
  TransferCandidateInput,
} from '../../lib/schemas/candidate-transfer';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { candidateTransferScopes } from '../authz/candidate-scope';
import type { VerticalId } from '../authz/types';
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
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { hasActiveApplication } from '../repositories/candidate-delete';
import {
  findCandidateTransferReplay,
  findCandidateTransferState,
  findOtherVerticals,
  insertCandidateTransfer,
  lockCandidateForTransfer,
  moveCandidateToVertical,
  verticalExists,
} from '../repositories/candidate-transfer';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { findEligibleSourcers } from '../repositories/sourcer-eligibility';
import { requestHash } from '../security/idempotency';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

const OPERATION = 'candidate.transfer_vertical';

function requireTransferAccess(auth: RequestContext['auth']) {
  requirePermission(auth, 'candidate.read');
  if (!hasAnyGrant(auth, 'candidate.transfer_vertical')) {
    if (auth.mfaWithheld.has('candidate.transfer_vertical'))
      throw new UnauthenticatedError('MFA_REQUIRED');
    throw new ForbiddenError();
  }
}

export async function readCandidateTransferOptions(
  ctx: RequestContext,
  rawId: string,
): Promise<CandidateTransferOptions> {
  requireTransferAccess(ctx.auth);
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const row = await findCandidateTransferState(
    ctx.db,
    id,
    candidateTransferScopes(ctx.auth),
  );
  if (!row) throw new NotFoundError();
  if (!row.canTransfer) throw new ForbiddenError();
  const verticals = await findOtherVerticals(ctx.db, row.verticalId);
  const owners = await findEligibleSourcers(
    ctx.db,
    verticals.map((item) => item.id),
  );
  return {
    verticals: verticals.map((item) => ({
      ...item,
      owners: owners
        .filter((owner) => owner.verticalId === item.id)
        .map(({ id: ownerId, fullName }) => ({ id: ownerId, fullName })),
    })),
  };
}

export async function transferCandidate(
  request: RequestContext,
  rawId: string,
  body: TransferCandidateInput,
  rawKey: string,
): Promise<CandidateTransferred> {
  requireTransferAccess(request.auth);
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
  requireTransferAccess(ctx.auth);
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
    const authors = await lockAuthors(ctx, tx, [body.newOwnerId]);
    const { auth } = authors;
    requireTransferAccess(auth);

    if (claim.replayed) {
      const stored = await findCandidateTransferReplay(tx, {
        candidateId: id,
        actorId: auth.userId,
        toVerticalId: body.toVerticalId,
      });
      if (!stored) throw new NotFoundError();
      return { id, verticalId: stored.toVerticalId };
    }

    const scopes = candidateTransferScopes(auth);
    const row = await lockCandidateForTransfer(tx, id, scopes);
    if (!row) throw new NotFoundError();
    if (!row.canTransfer) throw new ForbiddenError();
    if (row.verticalId === body.toVerticalId)
      throw new ValidationError([
        { path: 'body.toVerticalId', code: 'same_vertical' },
      ]);
    if (!(await verticalExists(tx, body.toVerticalId)))
      throw new ValidationError([
        { path: 'body.toVerticalId', code: 'not_found' },
      ]);
    if (
      !authors.isEligibleSourcer(
        body.newOwnerId,
        body.toVerticalId as VerticalId,
      )
    )
      throw new ValidationError(
        [{ path: 'body.newOwnerId', code: 'not_eligible' }],
        'OWNER_NOT_ELIGIBLE',
      );
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (await hasActiveApplication(tx, id))
      throw new ConflictError('CANDIDATE_HAS_ACTIVE_APPLICATIONS');
    const moved = await moveCandidateToVertical(tx, {
      candidateId: id,
      expectedVersion: row.version,
      scope: scopes.transfer,
      toVerticalId: body.toVerticalId,
      newOwnerId: body.newOwnerId,
      now,
    });
    if (!moved) throw new ConflictError('STALE_STATE');

    const writeContext = { ...ctx, auth };
    const eventId = await appendEvent(tx, writeContext, {
      type: 'candidate.vertical_transferred',
      subjectType: 'candidate',
      subjectId: id,
      verticalId: body.toVerticalId,
      candidateId: id,
      payload: {
        fromVerticalId: row.verticalId,
        toVerticalId: body.toVerticalId,
        newOwnerId: body.newOwnerId,
      },
      pii: { reason: body.reason },
    });
    await insertCandidateTransfer(tx, {
      candidateId: id,
      fromVerticalId: row.verticalId,
      toVerticalId: body.toVerticalId,
      transferredBy: auth.userId,
      transferredAt: now,
      eventId,
    });
    await writeAudit(tx, writeContext, {
      action: 'candidate.vertical_transferred',
      entityType: 'candidate',
      entityId: id,
      candidateId: id,
      before: {
        verticalId: row.verticalId,
        ownerId: row.ownerId,
        version: row.version,
      },
      after: {
        verticalId: body.toVerticalId,
        ownerId: body.newOwnerId,
        version: row.version + 1,
        reason: body.reason,
      },
    });
    for (const verticalId of [row.verticalId, body.toVerticalId])
      await emitCandidateChange(
        tx,
        writeContext,
        id,
        verticalId,
        'transferred',
      );
    return { id, verticalId: body.toVerticalId };
  });
}
