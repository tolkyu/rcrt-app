import { IDEMPOTENCY_TTL_MS } from '../../../lib/idempotency';
import type {
  BonusChange,
  PendingBonusChange,
} from '../../../lib/schemas/bonus';
import { can, hasAnyGrant, requirePermission } from '../../authz/can';
import type { AuthContext } from '../../authz/context';
import type { PermissionCode } from '../../authz/permissions';
import type { VerticalId } from '../../authz/types';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import {
  ConflictError,
  ForbiddenError,
  UnauthenticatedError,
  ValidationError,
} from '../../http/errors';
import type { ChangeRefusal } from '../../domain/bonus/types';
import type { BonusChangeRow } from '../../repositories/bonus';
import { claimIdempotencyKey } from '../../repositories/idempotency';

const CHANGE_OPERATION = 'bonus.change';

export const money = (value: bigint | null) => value?.toString() ?? null;
export const dollars = (value: bigint | null) => money(value && value / 100n);

export function bonusRefusal(refusal: ChangeRefusal) {
  switch (refusal.code) {
    case 'SCHEME_REQUIRED':
      return new ValidationError([
        { path: 'body.scheme', code: 'scheme_required' },
      ]);
    case 'SCHEME_NOT_ALLOWED':
      return new ValidationError(
        [{ path: 'body.scheme', code: 'scheme_not_allowed' }],
        'SCHEME_NOT_ALLOWED',
      );
    case 'BONUS_CHANGE_TOO_SOON':
      return new ConflictError(refusal.code, [], {
        nextChangeOn: refusal.nextChangeOn,
      });
    default:
      return new ConflictError(refusal.code);
  }
}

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
    declineReason: row.declineReason,
  };
}

export function requireBonusAccess(auth: AuthContext): void {
  requirePermission(auth, 'bonus.amount.read');
  if (
    !hasAnyGrant(auth, 'bonus.amount.decide') &&
    !hasAnyGrant(auth, 'bonus.amount.request')
  )
    throw new ForbiddenError();
}

export function proposesBonus(auth: AuthContext, verticalId: string): boolean {
  const vertical = { type: 'vertical', id: verticalId as VerticalId } as const;
  return (
    can(auth, 'bonus.amount.decide', vertical) ||
    can(auth, 'bonus.amount.request', vertical)
  );
}

export function toPending(
  row: {
    readonly id: string;
    readonly mode: BonusChange['mode'];
    readonly amountMinor: bigint | null;
    readonly reason: string;
    readonly requestedAt: Date;
    readonly requestedBy: string;
    readonly requestedByName: string;
  },
  viewerId: string,
): PendingBonusChange {
  return {
    id: row.id,
    mode: row.mode,
    amountMinor: money(row.amountMinor),
    reason: row.reason,
    requestedAt: row.requestedAt.toISOString(),
    requestedByName: row.requestedByName,
    own: row.requestedBy === viewerId,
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
