import { sql, type SQL } from 'drizzle-orm';
import { BONUS_CHANGE_PAGE } from '../../lib/bonus-options';
import {
  approveBonusChangeSchema,
  bonusChangeListQuerySchema,
  declineBonusChangeSchema,
  type ApproveBonusChangeInput,
  type BonusChange,
  type BonusChangeList,
  type BonusChangeListQuery,
  type DeclineBonusChangeInput,
  type ParsedBonusChange,
} from '../../lib/schemas/bonus';
import {
  decodeTimeUuidCursor,
  encodeTimeUuidCursor,
} from '../../lib/schemas/cursor';
import { writeAudit } from '../audit';
import { assertCan, requirePermission } from '../authz/can';
import { bonusChangeScope, positionScope, scopeWhere } from '../authz/scopes';
import { vacancyBonusWhere } from '../authz/vacancy-scope';
import type { VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { changeRefusal } from '../domain/bonus/changes';
import type { BonusSnapshot, ChangeFacts } from '../domain/bonus/types';
import { appendEvent, emitVacancyChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  decideBonusChange,
  findBonusChange,
  findLatestVacancyChange,
  findPendingChange,
  findPositionTerms,
  findScopedBonusChange,
  insertBonusChange,
  listActiveAdminIds,
  listBonusChanges,
  lockBonusChange,
  lockBonusPosition,
  lockVacancyBonusRow,
  setPositionBonus,
  setVacancyBonus,
  type BonusChangeRow,
} from '../repositories/bonus';
import {
  assertBonusWriteRight,
  bonusRefusal,
  claimChange,
  dollars,
  money,
  requireBonusAccess,
  toChange,
  type ChangeAttempt,
} from './shared/bonus-change';

type Target = ParsedBonusChange['target'];

interface TargetState {
  readonly verticalId: string;
  readonly ref: { positionId: string } | { vacancyId: string };
  readonly baseScheme: BonusChangeRow['scheme'];
  readonly facts: ChangeFacts;
}

async function lockTarget(
  tx: DbExecutor,
  { type, id }: Target,
  scope: SQL,
): Promise<TargetState> {
  if (type === 'POSITION') {
    const row = await lockBonusPosition(tx, scope, id);
    if (!row) throw new NotFoundError();
    const current: BonusSnapshot = {
      override: false,
      amountMinor: row.amountMinor,
      scheme: row.scheme,
    };
    return {
      verticalId: row.verticalId,
      ref: { positionId: id },
      baseScheme: row.scheme,
      facts: { target: 'POSITION', current, pendingRequest: false },
    };
  }
  const row = await lockVacancyBonusRow(tx, scope, id);
  if (!row) throw new NotFoundError();
  const [position, latest] = await Promise.all([
    findPositionTerms(tx, row.positionId),
    findLatestVacancyChange(tx, id),
  ]);
  return {
    verticalId: row.verticalId,
    ref: { vacancyId: id },
    baseScheme: position.scheme,
    facts: {
      target: 'VACANCY',
      current: {
        override: row.override,
        amountMinor: row.amountMinor,
        scheme: null,
      },
      pendingRequest: false,
      status: row.status,
      deleted: row.deletedAt !== null,
      positionScheme: position.scheme,
      lastApprovedAt: latest?.anchorAt ?? null,
    },
  };
}

const targetOf = (row: BonusChangeRow): Target =>
  row.positionId
    ? { type: 'POSITION', id: row.positionId }
    : { type: 'VACANCY', id: row.vacancyId! };

type DecisionEvent =
  | { type: 'bonus.change_requested'; pii: { reason: string } }
  | { type: 'bonus.change_approved'; pii?: undefined }
  | { type: 'bonus.change_declined'; pii: { reason: string } }
  | { type: 'bonus.change_withdrawn'; pii?: undefined };

async function recordRequestEvent(
  tx: DbExecutor,
  ctx: RequestContext,
  row: BonusChangeRow,
  { type, pii }: DecisionEvent,
  recipientUserIds: readonly string[],
): Promise<void> {
  const target = targetOf(row);
  await appendEvent(tx, ctx, {
    type,
    subjectType: target.type === 'POSITION' ? 'position' : 'vacancy',
    subjectId: target.id,
    verticalId: row.verticalId,
    ...(target.type === 'VACANCY' && { vacancyId: target.id }),
    sensitivity: 'BONUS',
    payload: {
      changeId: row.id,
      targetType: target.type,
      targetId: target.id,
      ...(type === 'bonus.change_requested' && {
        mode: row.mode,
        amountMinor: money(row.amountMinor),
      }),
      ...(recipientUserIds.length > 0 && {
        recipientUserIds: [...recipientUserIds],
      }),
    },
    ...(pii && { pii }),
  });
}

const auditTarget = (row: BonusChangeRow) => {
  const { type, id } = targetOf(row);
  return {
    entityType: type === 'POSITION' ? 'position' : 'vacancy',
    entityId: id,
  } as const;
};

export async function requestBonusChange(
  ctx: RequestContext,
  body: ParsedBonusChange,
  attempt: ChangeAttempt,
): Promise<BonusChange> {
  const { changeId, now } = attempt;
  const { type } = body.target;

  return ctx.db.transaction(async (tx) => {
    const claim = await claimChange(tx, ctx, attempt);
    const state = await lockTarget(
      tx,
      body.target,
      type === 'POSITION'
        ? scopeWhere(ctx.auth, 'bonus.amount.read', positionScope)
        : vacancyBonusWhere(ctx.auth),
    );
    assertCan(ctx.auth, 'bonus.amount.request', {
      type: 'vertical',
      id: state.verticalId as VerticalId,
    });
    if (claim.replayed) {
      const made = (await findBonusChange(tx, claim.resourceId))!;
      if (made.status === 'APPROVED' && made.requestedBy === made.decidedBy)
        throw new ForbiddenError();
      return toChange(made);
    }

    const amountMinor = body.mode === 'SET' ? BigInt(body.amountMinor) : null;
    const pending = await findPendingChange(tx, state.ref);
    const refusal = changeRefusal(
      { ...state.facts, pendingRequest: pending !== null },
      {
        intent: 'REQUEST',
        mode: body.mode,
        amountMinor,
        scheme: body.mode === 'SET' ? (body.scheme ?? null) : null,
        expected: {
          override: body.expected.override,
          amountMinor:
            body.expected.amountMinor === null
              ? null
              : BigInt(body.expected.amountMinor),
          scheme: body.expected.scheme,
        },
      },
      ctx.clock,
    );
    if (refusal) throw bonusRefusal(refusal);

    const { current } = state.facts;
    const row = await insertBonusChange(tx, {
      id: changeId,
      verticalId: state.verticalId,
      ...state.ref,
      mode: body.mode,
      amountMinor,
      scheme: null,
      baseOverride: current.override,
      baseAmountMinor: current.amountMinor,
      baseScheme: state.baseScheme,
      reason: body.reason,
      status: 'PENDING',
      requestedBy: ctx.auth.userId,
      requestedAt: now,
    });
    await recordRequestEvent(
      tx,
      ctx,
      row,
      { type: 'bonus.change_requested', pii: { reason: row.reason } },
      await listActiveAdminIds(tx),
    );
    await writeAudit(tx, ctx, {
      action: 'bonus.change_requested',
      ...auditTarget(row),
      before: {
        ...(type === 'VACANCY' && { bonusOverride: current.override }),
        bonusAmountUsd: dollars(current.amountMinor),
      },
      after: {
        ...(type === 'VACANCY' && { bonusOverride: row.mode !== 'INHERIT' }),
        bonusAmountUsd: dollars(row.amountMinor),
        reason: row.reason,
      },
    });
    return toChange(row);
  });
}

async function decide(
  ctx: RequestContext,
  rawId: string,
  assertMayDecide: (found: BonusChangeRow) => void,
  apply: (
    tx: DbExecutor,
    change: BonusChangeRow,
    state: TargetState,
    now: Date,
  ) => Promise<BonusChangeRow>,
): Promise<BonusChange> {
  requirePermission(ctx.auth, 'bonus.amount.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const scope = scopeWhere(ctx.auth, 'bonus.amount.read', bonusChangeScope);
  const found = await findScopedBonusChange(ctx.db, scope, id);
  if (!found) throw new NotFoundError();
  assertMayDecide(found);
  const now = ctx.clock.now();

  return ctx.db.transaction(async (tx) => {
    const state = await lockTarget(tx, targetOf(found), sql`true`);
    const change = await lockBonusChange(tx, scope, id);
    if (!change) throw new NotFoundError();
    if (change.status !== 'PENDING')
      throw new ConflictError('BONUS_REQUEST_DECIDED');
    return toChange(await apply(tx, change, state, now));
  });
}

async function applyApproval(
  tx: DbExecutor,
  ctx: RequestContext,
  change: BonusChangeRow,
  state: TargetState,
  pickedScheme: BonusChangeRow['scheme'],
  now: Date,
): Promise<BonusChangeRow> {
  if (pickedScheme && (change.vacancyId || change.mode !== 'SET'))
    throw new ValidationError(
      [{ path: 'body.scheme', code: 'scheme_not_allowed' }],
      'SCHEME_NOT_ALLOWED',
    );
  const { current } = state.facts;
  const refusal = changeRefusal(
    { ...state.facts, pendingRequest: true },
    {
      intent: 'APPROVE',
      mode: change.mode,
      amountMinor: change.amountMinor,
      scheme: pickedScheme,
      expected: {
        override: change.baseOverride,
        amountMinor: change.baseAmountMinor,
        scheme: change.positionId ? change.baseScheme : null,
      },
    },
    ctx.clock,
  );
  if (refusal) throw bonusRefusal(refusal);

  const scheme = pickedScheme ?? current.scheme;
  const row = await decideBonusChange(tx, change.id, {
    status: 'APPROVED',
    decidedBy: ctx.auth.userId,
    decidedAt: now,
    scheme: change.positionId && change.mode === 'SET' ? scheme : null,
  });
  const reason = change.reason;
  if (change.positionId) {
    await setPositionBonus(
      tx,
      change.positionId,
      { bonusAmountMinor: change.amountMinor, bonusScheme: scheme },
      now,
    );
    const before = {
      amountMinor: money(current.amountMinor),
      scheme: current.scheme,
    };
    await appendEvent(tx, ctx, {
      type: 'position.bonus_changed',
      subjectType: 'position',
      subjectId: change.positionId,
      verticalId: change.verticalId,
      sensitivity: 'BONUS',
      payload: {
        changeId: change.id,
        from: before,
        to: { amountMinor: money(change.amountMinor), scheme },
      },
      pii: { reason },
    });
    await writeAudit(tx, ctx, {
      action: 'bonus.change_approved',
      ...auditTarget(change),
      before: {
        bonusAmountUsd: dollars(current.amountMinor),
        bonusScheme: current.scheme,
      },
      after: {
        bonusAmountUsd: dollars(change.amountMinor),
        bonusScheme: scheme,
      },
    });
  } else {
    const vacancyId = change.vacancyId!;
    const override = change.mode !== 'INHERIT';
    await setVacancyBonus(tx, vacancyId, {
      bonusOverride: override,
      bonusAmountMinor: change.amountMinor,
    });
    await appendEvent(tx, ctx, {
      type: 'vacancy.bonus_changed',
      subjectType: 'vacancy',
      subjectId: vacancyId,
      verticalId: change.verticalId,
      vacancyId,
      sensitivity: 'BONUS',
      payload: {
        changeId: change.id,
        from: {
          override: current.override,
          amountMinor: money(current.amountMinor),
        },
        to: { override, amountMinor: money(change.amountMinor) },
      },
      pii: { reason },
    });
    await writeAudit(tx, ctx, {
      action: 'bonus.change_approved',
      ...auditTarget(change),
      before: {
        bonusOverride: current.override,
        bonusAmountUsd: dollars(current.amountMinor),
      },
      after: {
        bonusOverride: override,
        bonusAmountUsd: dollars(change.amountMinor),
      },
    });
    await emitVacancyChange(
      tx,
      ctx,
      vacancyId,
      { verticalId: change.verticalId },
      'updated',
    );
  }
  await recordRequestEvent(tx, ctx, row, { type: 'bonus.change_approved' }, [
    row.requestedBy,
  ]);
  return row;
}

const assertDecideRight = (ctx: RequestContext) => () =>
  assertBonusWriteRight(ctx.auth, 'bonus.amount.decide');

export async function approveBonusChange(
  ctx: RequestContext,
  rawId: string,
  input: ApproveBonusChangeInput,
): Promise<BonusChange> {
  const { scheme } = approveBonusChangeSchema.parse(input);
  return decide(ctx, rawId, assertDecideRight(ctx), (tx, change, state, now) =>
    applyApproval(tx, ctx, change, state, scheme ?? null, now),
  );
}

export async function declineBonusChange(
  ctx: RequestContext,
  rawId: string,
  input: DeclineBonusChangeInput,
): Promise<BonusChange> {
  const { reason } = declineBonusChangeSchema.parse(input);
  return decide(
    ctx,
    rawId,
    assertDecideRight(ctx),
    async (tx, change, _state, now) => {
      const row = await decideBonusChange(tx, change.id, {
        status: 'DECLINED',
        decidedBy: ctx.auth.userId,
        decidedAt: now,
        declineReason: reason,
      });
      await recordRequestEvent(
        tx,
        ctx,
        row,
        { type: 'bonus.change_declined', pii: { reason } },
        [row.requestedBy],
      );
      await writeAudit(tx, ctx, {
        action: 'bonus.change_declined',
        ...auditTarget(row),
        after: { reason },
      });
      return row;
    },
  );
}

export async function withdrawBonusChange(
  ctx: RequestContext,
  rawId: string,
): Promise<BonusChange> {
  return decide(
    ctx,
    rawId,
    (found) => {
      if (found.requestedBy !== ctx.auth.userId) throw new ForbiddenError();
    },
    async (tx, change, _state, now) => {
      const row = await decideBonusChange(tx, change.id, {
        status: 'WITHDRAWN',
        decidedBy: ctx.auth.userId,
        decidedAt: now,
      });
      await recordRequestEvent(
        tx,
        ctx,
        row,
        { type: 'bonus.change_withdrawn' },
        await listActiveAdminIds(tx),
      );
      await writeAudit(tx, ctx, {
        action: 'bonus.change_withdrawn',
        ...auditTarget(row),
      });
      return row;
    },
  );
}

export async function listBonusChangeRequests(
  ctx: RequestContext,
  input: BonusChangeListQuery,
): Promise<BonusChangeList> {
  requireBonusAccess(ctx.auth);
  const { status, cursor, requestsOnly } =
    bonusChangeListQuerySchema.parse(input);
  const rows = await listBonusChanges(
    ctx.db,
    scopeWhere(ctx.auth, 'bonus.amount.read', bonusChangeScope),
    status,
    cursor ? decodeTimeUuidCursor(cursor) : null,
    requestsOnly === 'true',
  );
  const page = rows.slice(0, BONUS_CHANGE_PAGE);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      ...toChange(row),
      verticalId: row.verticalId,
      targetName: row.targetName,
      requestedByName: row.requestedByName,
      own: row.requestedBy === ctx.auth.userId,
      base: {
        override: row.baseOverride,
        amountMinor: money(row.baseAmountMinor),
        scheme: row.baseScheme,
      },
    })),
    nextCursor:
      rows.length > BONUS_CHANGE_PAGE && last
        ? encodeTimeUuidCursor({ at: last.requestedAt, id: last.id })
        : null,
  };
}
