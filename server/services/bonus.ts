import { randomUUID } from 'node:crypto';
import { idempotencyKeySchema } from '../../lib/idempotency';
import {
  bonusPositionListQuerySchema,
  createBonusChangeSchema,
  createBonusTargetSchema,
  type BonusChange,
  type BonusPositionList,
  type BonusPositionListQuery,
  type CreateBonusChangeInput,
  type ParsedBonusChange,
} from '../../lib/schemas/bonus';
import { POSITION_LIST_LIMIT } from '../../lib/schemas/position';
import { writeAudit } from '../audit';
import { assertCan, hasAnyGrant, requirePermission } from '../authz/can';
import { findVisibleOrThrow, positionScope, scopeWhere } from '../authz/scopes';
import type { AuthContext } from '../authz/context';
import type { PermissionCode } from '../authz/permissions';
import type { RequestContext } from '../context/request-context';
import { changeRefusal } from '../domain/bonus/changes';
import type { BonusSnapshot } from '../domain/bonus/types';
import { appendEvent } from '../events';
import { ConflictError, ForbiddenError, ValidationError } from '../http/errors';
import { assertBonusWriteRight } from './shared/bonus-change';
import {
  findBonusChange,
  insertBonusChange,
  listBonusPositions,
  lockBonusPosition,
  setPositionBonus,
} from '../repositories/bonus';
import { requestHash } from '../security/idempotency';
import { PositionListOverflowError } from './position';
import {
  claimChange,
  dollars,
  money,
  toChange,
  type ChangeAttempt,
} from './shared/bonus-change';
import { changeVacancyBonus } from './vacancy-bonus';

function requireBonusAccess(
  auth: AuthContext,
  codes: readonly PermissionCode[],
): void {
  requirePermission(auth, 'bonus.amount.read');
  if (!codes.some((code) => hasAnyGrant(auth, code)))
    throw new ForbiddenError();
}

export async function listPositionBonuses(
  ctx: RequestContext,
  input: BonusPositionListQuery,
): Promise<BonusPositionList> {
  requireBonusAccess(ctx.auth, ['bonus.amount.decide', 'bonus.amount.request']);
  const { verticalId } = bonusPositionListQuerySchema.parse(input);
  const rows = await listBonusPositions(
    ctx.db,
    scopeWhere(ctx.auth, 'bonus.amount.read', positionScope),
    verticalId,
  );
  if (rows.length > POSITION_LIST_LIMIT) throw new PositionListOverflowError();
  return {
    items: rows.map((row) => ({
      ...row,
      amountMinor: money(row.amountMinor),
    })),
  };
}

const targetSchema = createBonusTargetSchema.catch({ target: null });

export function assertMayChangeBonusTarget(
  auth: AuthContext,
  body: unknown,
): void {
  if (targetSchema.parse(body).target?.type === 'POSITION')
    assertBonusWriteRight(auth, 'settings.bonus_schemes.manage');
}

export async function changeBonus(
  ctx: RequestContext,
  input: CreateBonusChangeInput,
  rawKey: string,
): Promise<BonusChange> {
  requirePermission(ctx.auth, 'bonus.amount.read');
  const key = idempotencyKeySchema.parse(rawKey);
  const body = createBonusChangeSchema.parse(input);
  const attempt = {
    key,
    hash: requestHash(body),
    changeId: randomUUID(),
    now: ctx.clock.now(),
  };
  return body.target.type === 'VACANCY'
    ? changeVacancyBonus(ctx, body, attempt)
    : changePositionBonus(ctx, body, attempt);
}

async function changePositionBonus(
  ctx: RequestContext,
  body: ParsedBonusChange,
  attempt: ChangeAttempt,
): Promise<BonusChange> {
  assertBonusWriteRight(ctx.auth, 'settings.bonus_schemes.manage');
  const { changeId, now } = attempt;
  const positionId = body.target.id;

  return ctx.db.transaction(async (tx) => {
    const claim = await claimChange(tx, ctx, attempt);

    const current = await findVisibleOrThrow(
      ctx.auth,
      'bonus.amount.read',
      positionScope,
      (scope) => lockBonusPosition(tx, scope, positionId),
    );
    assertCan(ctx.auth, 'settings.bonus_schemes.manage', { type: 'settings' });
    if (claim.replayed)
      return toChange((await findBonusChange(tx, claim.resourceId))!);

    const before: BonusSnapshot = {
      override: false,
      amountMinor: current.amountMinor,
      scheme: current.scheme,
    };
    const amountMinor = body.mode === 'SET' ? BigInt(body.amountMinor) : null;
    const change = {
      intent: 'DIRECT' as const,
      mode: body.mode,
      amountMinor,
      scheme: body.mode === 'SET' ? (body.scheme ?? null) : null,
      expected: {
        override: false,
        amountMinor:
          body.expected.amountMinor === null
            ? null
            : BigInt(body.expected.amountMinor),
        scheme: body.expected.scheme,
      },
    };
    const refusal = changeRefusal(
      { target: 'POSITION', current: before, pendingRequest: false },
      change,
      ctx.clock,
    );
    if (refusal?.code === 'SCHEME_REQUIRED')
      throw new ValidationError([
        { path: 'body.scheme', code: 'scheme_required' },
      ]);
    if (refusal) throw new ConflictError(refusal.code);

    const scheme = change.scheme ?? current.scheme;
    const row = await insertBonusChange(tx, {
      id: changeId,
      verticalId: current.verticalId,
      positionId,
      mode: body.mode,
      amountMinor,
      scheme: body.mode === 'SET' ? scheme : null,
      baseOverride: false,
      baseAmountMinor: current.amountMinor,
      baseScheme: current.scheme,
      reason: body.reason,
      status: 'APPROVED',
      requestedBy: ctx.auth.userId,
      requestedAt: now,
      decidedBy: ctx.auth.userId,
      decidedAt: now,
    });
    await setPositionBonus(
      tx,
      positionId,
      { bonusAmountMinor: amountMinor, bonusScheme: scheme },
      now,
    );
    await appendEvent(tx, ctx, {
      type: 'position.bonus_changed',
      subjectType: 'position',
      subjectId: positionId,
      verticalId: current.verticalId,
      sensitivity: 'BONUS',
      payload: {
        changeId,
        from: {
          amountMinor: money(current.amountMinor),
          scheme: current.scheme,
        },
        to: { amountMinor: money(amountMinor), scheme },
      },
      pii: { reason: body.reason },
    });
    await writeAudit(tx, ctx, {
      action: 'position.bonus_changed',
      entityType: 'position',
      entityId: positionId,
      before: {
        bonusAmountUsd: dollars(current.amountMinor),
        bonusScheme: current.scheme,
      },
      after: {
        bonusAmountUsd: dollars(amountMinor),
        bonusScheme: scheme,
        reason: body.reason,
      },
    });
    return toChange(row);
  });
}
