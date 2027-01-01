import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import type { MergeCandidatesInput } from '../../lib/schemas/candidate-merge';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidateMergeWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { appendEvent, emitCandidateChange, emitChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  hasActiveApplicationInSameGroup,
  isMergeTargetEarlier,
  lockCandidateForMerge,
  markCandidateMerged,
  moveAndRenumberFiles,
  moveApplications,
  repointMergedChildren,
  touchMergeWinner,
  type MergeCandidateRow,
} from '../repositories/candidate-merge';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { movePrivateNotes } from '../repositories/private-note';
import { requestHash } from '../security/idempotency';
import { readCandidateCard } from './candidate-card';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

const MERGE_OPERATION = 'candidate.merge';

function requireMergeAccess(auth: RequestContext['auth']) {
  requirePermission(auth, 'candidate.read');
  if (!hasAnyGrant(auth, 'candidate.merge')) {
    if (auth.mfaWithheld.has('candidate.merge'))
      throw new UnauthenticatedError('MFA_REQUIRED');
    throw new ForbiddenError();
  }
}

async function lockBoth(
  tx: DbExecutor,
  scopes: Parameters<typeof lockCandidateForMerge>[2],
  ids: readonly string[],
) {
  const rows = new Map<string, MergeCandidateRow>();
  for (const id of [...ids].sort()) {
    const row = await lockCandidateForMerge(tx, id, scopes);
    if (!row) throw new NotFoundError();
    rows.set(id, row);
  }
  return rows;
}

interface FormerEmployee {
  readonly formerEmployee: boolean;
  readonly formerEmployeeLeftOn: string | null;
}

function inheritedFormerEmployee(
  winner: FormerEmployee,
  loser: FormerEmployee,
): { readonly leftOn: string | null } | null {
  if (!loser.formerEmployee) return null;
  const leftOn =
    winner.formerEmployee &&
    (!winner.formerEmployeeLeftOn ||
      (loser.formerEmployeeLeftOn &&
        winner.formerEmployeeLeftOn > loser.formerEmployeeLeftOn))
      ? winner.formerEmployeeLeftOn
      : loser.formerEmployeeLeftOn;
  return winner.formerEmployee && leftOn === winner.formerEmployeeLeftOn
    ? null
    : { leftOn };
}

export async function mergeCandidates(
  ctx: RequestContext,
  rawId: string,
  body: MergeCandidatesInput,
  rawKey: string,
): Promise<CandidateCard> {
  requireMergeAccess(ctx.auth);
  const loserId = uuidOf(rawId);
  if (!loserId) throw new NotFoundError();
  const winnerId = body.intoCandidateId;
  if (winnerId === loserId)
    throw new ValidationError(
      [{ path: 'body.intoCandidateId', code: 'same_candidate' }],
      'MERGE_SAME_CANDIDATE',
    );
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ candidateId: loserId, ...body });
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);

  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: MERGE_OPERATION,
      key,
      requestHash: hash,
      resourceId: winnerId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    const { auth } = await lockAuthors(ctx, tx, []);
    const scoped = { ...ctx, auth };
    requireMergeAccess(auth);
    const scopes = {
      read: candidateReadWhere(auth),
      merge: candidateMergeWhere(auth),
    };
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const target = await lockCandidateForMerge(tx, claim.resourceId, scopes);
      if (!target) throw new NotFoundError();
      if (!target.canMerge) throw new ForbiddenError();
      return readCandidateCard(scoped, tx, claim.resourceId);
    }

    const rows = await lockBoth(tx, scopes, [loserId, winnerId]);
    const loser = rows.get(loserId)!;
    const winner = rows.get(winnerId)!;
    if (!loser.canMerge || !winner.canMerge) throw new ForbiddenError();
    if (loser.verticalId !== winner.verticalId)
      throw new ConflictError('MERGE_CROSS_VERTICAL');
    if (!(await isMergeTargetEarlier(tx, { winnerId, loserId })))
      throw new ValidationError(
        [{ path: 'body.intoCandidateId', code: 'not_older' }],
        'MERGE_TARGET_NOT_OLDER',
      );
    if (
      loser.version !== body.expectedVersion ||
      winner.version !== body.intoExpectedVersion
    )
      throw new ConflictError('STALE_STATE');
    if (await hasActiveApplicationInSameGroup(tx, winnerId, loserId))
      throw new ConflictError('MERGE_ACTIVE_SAME_GROUP');

    const moved = await moveApplications(tx, loserId, winnerId, now);
    for (const { id, verticalId } of moved)
      await emitChange(tx, ctx, {
        entityType: 'application',
        entityId: id,
        kind: 'candidate_merged',
        topic: { verticalId },
      });
    const movedDocuments = await moveAndRenumberFiles(tx, loserId, winnerId);
    await movePrivateNotes(tx, loserId, winnerId);
    const repointed = await repointMergedChildren(tx, loserId, winnerId);
    const merged = await markCandidateMerged(tx, {
      loserId,
      loserVersion: loser.version,
      winnerId,
      actorId: auth.userId,
      reason: body.reason,
      now,
    });
    const inheritedFlag = inheritedFormerEmployee(winner, loser);
    const touched = await touchMergeWinner(tx, {
      winnerId,
      winnerVersion: winner.version,
      lastActivityAt:
        loser.lastActivityAt > winner.lastActivityAt
          ? loser.lastActivityAt
          : winner.lastActivityAt,
      ...(inheritedFlag ? { formerEmployee: inheritedFlag } : {}),
      now,
    });
    if (!merged || !touched) throw new ConflictError('STALE_STATE');

    await appendEvent(tx, ctx, {
      type: 'candidate.merged',
      subjectType: 'candidate',
      subjectId: loserId,
      verticalId: loser.verticalId,
      candidateId: loserId,
      payload: { intoCandidateId: winnerId },
      pii: { reason: body.reason },
    });
    await appendEvent(tx, ctx, {
      type: 'candidate.merged',
      subjectType: 'candidate',
      subjectId: winnerId,
      verticalId: winner.verticalId,
      candidateId: winnerId,
      payload: { mergedCandidateId: loserId },
    });
    if (inheritedFlag) {
      await appendEvent(tx, ctx, {
        type: 'candidate.flag_set',
        subjectType: 'candidate',
        subjectId: winnerId,
        verticalId: winner.verticalId,
        candidateId: winnerId,
        payload: { flag: 'FORMER_EMPLOYEE' },
      });
      await writeAudit(tx, ctx, {
        action: 'candidate.flag_set',
        entityType: 'candidate',
        entityId: winnerId,
        candidateId: winnerId,
        before: {
          formerEmployee: winner.formerEmployee,
          formerEmployeeLeftOn: winner.formerEmployeeLeftOn,
          version: winner.version,
        },
        after: {
          formerEmployee: true,
          formerEmployeeLeftOn: inheritedFlag.leftOn,
          version: winner.version + 1,
        },
        details: {
          flag: 'FORMER_EMPLOYEE',
          cause: 'MERGE',
          counterpartId: loserId,
        },
      });
    }
    const details = {
      movedApplications: moved.length,
      movedDocuments,
      repointedMerges: repointed,
    };
    await writeAudit(tx, ctx, {
      action: 'candidate.merged',
      entityType: 'candidate',
      entityId: loserId,
      candidateId: loserId,
      before: { mergedIntoId: null, version: loser.version },
      after: {
        mergedIntoId: winnerId,
        reason: body.reason,
        version: loser.version + 1,
      },
      details: { ...details, role: 'LOSER', counterpartId: winnerId },
    });
    await writeAudit(tx, ctx, {
      action: 'candidate.merged',
      entityType: 'candidate',
      entityId: winnerId,
      candidateId: winnerId,
      before: { version: winner.version },
      after: { version: winner.version + 1 },
      details: { ...details, role: 'WINNER', counterpartId: loserId },
    });
    await emitCandidateChange(tx, ctx, loserId, loser.verticalId, 'updated');
    await emitCandidateChange(tx, ctx, winnerId, winner.verticalId, 'updated');
    return readCandidateCard(scoped, tx, winnerId);
  });
}
