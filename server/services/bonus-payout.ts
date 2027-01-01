import { randomUUID } from 'node:crypto';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import { kyivDate } from '../../lib/kyiv-date';
import {
  bonusPayoutResultSchema,
  markBonusPaidSchema,
  undoBonusPaidSchema,
  type BonusPayoutResult,
  type MarkBonusPaidInput,
  type UndoBonusPaidInput,
} from '../../lib/schemas/bonus-payout';
import { writeAudit } from '../audit';
import { requirePermission } from '../authz/can';
import { bonusPartScope, scopeWhere } from '../authz/scopes';
import type { RequestContext } from '../context/request-context';
import { payoutMonthAllowed, payoutRefusal } from '../domain/bonus/payout';
import { fixedClock } from '../domain/clock';
import { appendEvents } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  findPayoutReceipt,
  lockPayoutParts,
  updatePayoutParts,
} from '../repositories/bonus-payout';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { requestHash } from '../security/idempotency';
import { assertBonusWriteRight } from './shared/bonus-change';

type Command =
  | {
      readonly kind: 'markPaid';
      readonly body: ReturnType<typeof markBonusPaidSchema.parse>;
    }
  | {
      readonly kind: 'undoPaid';
      readonly body: ReturnType<typeof undoBonusPaidSchema.parse>;
    };

async function pay(
  ctx: RequestContext,
  command: Command,
  rawKey: string,
): Promise<BonusPayoutResult> {
  const key = idempotencyKeySchema.parse(rawKey);
  const now = ctx.clock.now();
  const writeContext = { ...ctx, clock: fixedClock(now) };
  const { partIds } = command.body;
  const hash = requestHash(command.body);
  const operationId = randomUUID();
  const type =
    command.kind === 'markPaid' ? 'bonus.paid' : 'bonus.payment_undone';
  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: type,
      key,
      requestHash: hash,
      resourceId: operationId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claim.replayed && claim.requestHash !== hash)
      throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
    const rows = await lockPayoutParts(
      tx,
      partIds,
      scopeWhere(ctx.auth, 'bonus.mark_paid', bonusPartScope),
    );
    if (rows.length !== partIds.length) throw new NotFoundError();
    if (rows.some((row) => row.recipientId === ctx.auth.userId))
      throw new ForbiddenError('SELF_BENEFIT_FORBIDDEN');
    if (claim.replayed)
      return bonusPayoutResultSchema.parse(
        await findPayoutReceipt(tx, claim.resourceId, ctx.auth.userId),
      );
    for (const row of rows) {
      const refusal = payoutRefusal(row, command.kind, ctx.auth.userId);
      if (refusal) throw new ConflictError(refusal);
    }
    const month =
      command.kind === 'markPaid'
        ? (command.body.payoutMonth ?? kyivDate(now).slice(0, 7))
        : null;
    if (
      month &&
      rows.some(
        (row) => !payoutMonthAllowed(month, row.earnedOn!, writeContext.clock),
      )
    )
      throw new ValidationError([
        { path: 'body.payoutMonth', code: 'invalid_payout_month' },
      ]);
    await updatePayoutParts(
      tx,
      partIds,
      month ? { month, actorId: ctx.auth.userId } : null,
      now,
    );
    await appendEvents(
      tx,
      writeContext,
      rows.map((row) => ({
        type,
        subjectType: 'bonus_part',
        subjectId: row.id,
        applicationId: row.applicationId,
        candidateId: row.candidateId,
        vacancyId: row.vacancyId,
        verticalId: row.verticalId,
        sensitivity: 'BONUS',
        payload: {
          partId: row.id,
          kind: row.kind,
          amountMinor: row.amountMinor.toString(),
          payoutMonth: month ?? row.payoutMonth!.slice(0, 7),
          recipientUserIds: [row.recipientId!],
        },
        ...(command.kind === 'undoPaid' && {
          pii: { reason: command.body.reason },
        }),
      })),
    );
    const result = bonusPayoutResultSchema.parse({
      items: rows
        .map((row) => ({
          id: row.id,
          state: month ? 'PAID' : 'EARNED',
          amountMinor: row.amountMinor.toString(),
          earnedOn: row.earnedOn,
          payoutMonth: month,
          paidAt: month ? now.toISOString() : null,
          paidBy: month ? ctx.auth.userId : null,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    });
    await writeAudit(tx, writeContext, {
      action: type,
      entityType: 'bonus_payment',
      entityId: operationId,
      after: result,
      details: { count: rows.length },
    });
    return result;
  });
}

export async function markBonusPaid(
  ctx: RequestContext,
  input: MarkBonusPaidInput,
  key: string,
) {
  requirePermission(ctx.auth, 'bonus.read');
  assertBonusWriteRight(ctx.auth, 'bonus.mark_paid');
  return pay(
    ctx,
    { kind: 'markPaid', body: markBonusPaidSchema.parse(input) },
    key,
  );
}

export async function undoBonusPaid(
  ctx: RequestContext,
  input: UndoBonusPaidInput,
  key: string,
) {
  requirePermission(ctx.auth, 'bonus.read');
  assertBonusWriteRight(ctx.auth, 'bonus.mark_paid');
  return pay(
    ctx,
    { kind: 'undoPaid', body: undoBonusPaidSchema.parse(input) },
    key,
  );
}
