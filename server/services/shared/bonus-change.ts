import { IDEMPOTENCY_TTL_MS } from '../../../lib/idempotency';
import type { BonusChange } from '../../../lib/schemas/bonus';
import { hasAnyGrant } from '../../authz/can';
import type { AuthContext } from '../../authz/context';
import type { PermissionCode } from '../../authz/permissions';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import {
  ConflictError,
  ForbiddenError,
  UnauthenticatedError,
} from '../../http/errors';
import type { BonusChangeRow } from '../../repositories/bonus';
import { claimIdempotencyKey } from '../../repositories/idempotency';

const CHANGE_OPERATION = 'bonus.change';

export const money = (value: bigint | null) => value?.toString() ?? null;
export const dollars = (value: bigint | null) => money(value && value / 100n);

export function assertStepUpNotNeeded(
  auth: AuthContext,
  code: PermissionCode,
): void {
  if (!hasAnyGrant(auth, code) && auth.mfaWithheld.has(code))
    throw new UnauthenticatedError('MFA_REQUIRED');
}

export function assertBonusWriteRight(
  auth: AuthContext,
  code: PermissionCode,
): void {
  assertStepUpNotNeeded(auth, code);
  if (!hasAnyGrant(auth, code)) throw new ForbiddenError();
}

export function toChange(row: BonusChangeRow): BonusChange {
  return {
    id: row.id,
    target: row.positionId
      ? { type: 'POSITION', id: row.positionId }
      : { type: 'VACANCY', id: row.vacancyId! },
    mode: row.mode,
    amountMinor: money(row.amountMinor),
    scheme: row.scheme,
    status: row.status,
    reason: row.reason,
    requestedAt: row.requestedAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

export interface ChangeAttempt {
  readonly key: string;
  readonly hash: string;
  readonly changeId: string;
  readonly now: Date;
}

export async function claimChange(
  tx: DbExecutor,
  ctx: RequestContext,
  { key, hash, changeId, now }: ChangeAttempt,
) {
  const claim = await claimIdempotencyKey(tx, {
    userId: ctx.auth.userId,
    operation: CHANGE_OPERATION,
    key,
    requestHash: hash,
    resourceId: changeId,
    now,
    expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
  });
  if (claim.replayed && claim.requestHash !== hash)
    throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
  return claim;
}
