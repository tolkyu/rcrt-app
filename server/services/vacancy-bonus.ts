import { kyivDate } from '../../lib/kyiv-date';
import type {
  BonusChange,
  ParsedBonusChange,
  VacancyBonus,
} from '../../lib/schemas/bonus';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { vacancyBonusWhere } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import {
  changeRefusal,
  isCorrectable,
  nextVacancyChangeOn,
} from '../domain/bonus/changes';
import { resolveVacancyBonus } from '../domain/bonus/terms';
import { appendEvent, emitVacancyChange } from '../events';
import { NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findBonusChange,
  findLatestVacancyChange,
  findPendingChange,
  findPositionTerms,
  findVacancyBonusRow,
  insertBonusChange,
  lockVacancyBonusRow,
  setVacancyBonus,
  supersedePendingChange,
} from '../repositories/bonus';
import {
  assertBonusWriteRight,
  assertStepUpNotNeeded,
  bonusRefusal,
  claimChange,
  dollars,
  money,
  proposesBonus,
  toChange,
  toPending,
  type ChangeAttempt,
} from './shared/bonus-change';

export async function getVacancyBonus(
  ctx: RequestContext,
  rawId: string,
): Promise<VacancyBonus> {
  requirePermission(ctx.auth, 'bonus.amount.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const row = await findVacancyBonusRow(
    ctx.db,
    vacancyBonusWhere(ctx.auth),
    id,
  );
  if (!row || row.deletedAt) throw new NotFoundError();
  const proposes = proposesBonus(ctx.auth, row.verticalId);
  const open = row.status === 'OPEN' || row.status === 'ON_HOLD';
  const [position, latest, pending] = await Promise.all([
    findPositionTerms(ctx.db, row.positionId),
    proposes ? findLatestVacancyChange(ctx.db, id) : null,
    proposes && open ? findPendingChange(ctx.db, { vacancyId: id }) : null,
  ]);
  const terms = resolveVacancyBonus(position, row);
  const base = {
    terms: terms && {
      amountMinor: terms.amountMinor.toString(),
      scheme: terms.scheme,
    },
    source: row.override
      ? row.amountMinor === null
        ? ('REMOVED' as const)
        : ('VACANCY' as const)
      : terms
        ? ('POSITION' as const)
        : ('NONE' as const),
  };
  if (!proposes) return base;
  const now = ctx.clock.now();
  const correction =
    hasAnyGrant(ctx.auth, 'vacancy.bonus.update') && isCorrectable(latest, now);
  const nextChangeOn = nextVacancyChangeOn(latest?.anchorAt ?? null);
  return {
    ...base,
    pendingChange: pending && toPending(pending, ctx.auth.userId),
    nextChangeFrom:
      nextChangeOn !== null && kyivDate(now) < nextChangeOn
        ? nextChangeOn
        : null,
    editing: {
      override: row.override,
      amountMinor: money(row.amountMinor),
      positionScheme: position.scheme,
      correction,
      nextChangeIfSaved: nextVacancyChangeOn(
        correction && latest ? latest.anchorAt : now,
      )!,
    },
  };
}

export async function changeVacancyBonus(
  ctx: RequestContext,
  body: ParsedBonusChange,
  attempt: ChangeAttempt,
): Promise<BonusChange> {
  const { changeId, now } = attempt;
  const vacancyId = body.target.id;

  assertStepUpNotNeeded(ctx.auth, 'vacancy.bonus.update');

  return ctx.db.transaction(async (tx) => {
    const claim = await claimChange(tx, ctx, attempt);
    const current = await lockVacancyBonusRow(
      tx,
      vacancyBonusWhere(ctx.auth),
      vacancyId,
    );
    if (!current) throw new NotFoundError();
    assertBonusWriteRight(ctx.auth, 'vacancy.bonus.update');
    if (claim.replayed)
      return toChange((await findBonusChange(tx, claim.resourceId))!);

    const position = await findPositionTerms(tx, current.positionId);
    const latest = await findLatestVacancyChange(tx, vacancyId);
    const correction = isCorrectable(latest, now) ? latest : null;
    const amountMinor = body.mode === 'SET' ? BigInt(body.amountMinor) : null;
    const refusal = changeRefusal(
      {
        target: 'VACANCY',
        current: {
          override: current.override,
          amountMinor: current.amountMinor,
          scheme: null,
        },
        pendingRequest: false,
        status: current.status,
        deleted: current.deletedAt !== null,
        positionScheme: position.scheme,
        lastApprovedAt: correction ? null : (latest?.anchorAt ?? null),
      },
      {
        intent: 'DIRECT',
        mode: body.mode,
        amountMinor,
        scheme: null,
        expected: {
          override: body.expected.override,
          amountMinor:
            body.expected.amountMinor === null
              ? null
              : BigInt(body.expected.amountMinor),
          scheme: null,
        },
      },
      ctx.clock,
    );
    if (refusal) throw bonusRefusal(refusal);

    const override = body.mode !== 'INHERIT';
    const row = await insertBonusChange(tx, {
      id: changeId,
      verticalId: current.verticalId,
      vacancyId,
      mode: body.mode,
      amountMinor,
      scheme: null,
      baseOverride: current.override,
      baseAmountMinor: current.amountMinor,
      baseScheme: position.scheme,
      reason: body.reason,
      correctsId: correction?.id ?? null,
      status: 'APPROVED',
      requestedBy: ctx.auth.userId,
      requestedAt: now,
      decidedBy: ctx.auth.userId,
      decidedAt: now,
    });
    const supersededChangeId = await supersedePendingChange(
      tx,
      { vacancyId },
      ctx.auth.userId,
      now,
    );
    await setVacancyBonus(tx, vacancyId, {
      bonusOverride: override,
      bonusAmountMinor: amountMinor,
    });
    await appendEvent(tx, ctx, {
      type: 'vacancy.bonus_changed',
      subjectType: 'vacancy',
      subjectId: vacancyId,
      verticalId: current.verticalId,
      vacancyId,
      sensitivity: 'BONUS',
      payload: {
        changeId,
        from: {
          override: current.override,
          amountMinor: money(current.amountMinor),
        },
        to: { override, amountMinor: money(amountMinor) },
        ...(supersededChangeId && { supersededChangeId }),
      },
      pii: { reason: body.reason },
    });
    await writeAudit(tx, ctx, {
      action: 'vacancy.bonus_changed',
      entityType: 'vacancy',
      entityId: vacancyId,
      before: {
        bonusOverride: current.override,
        bonusAmountUsd: dollars(current.amountMinor),
      },
      after: {
        bonusOverride: override,
        bonusAmountUsd: dollars(amountMinor),
        reason: body.reason,
      },
    });
    await emitVacancyChange(
      tx,
      ctx,
      vacancyId,
      { verticalId: current.verticalId },
      'updated',
    );
    return toChange(row);
  });
}
