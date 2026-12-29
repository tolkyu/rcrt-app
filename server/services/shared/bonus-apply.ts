import type { BONUS_SCHEMES } from '../../../lib/bonus-options';
import { writeAudit } from '../../audit';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { appendEvent, emitVacancyChange } from '../../events';
import { setPositionBonus, setVacancyBonus } from '../../repositories/bonus';
import { dollars, money } from './bonus-change';

interface PositionTerms {
  readonly amountMinor: bigint | null;
  readonly scheme: (typeof BONUS_SCHEMES)[number] | null;
}
interface VacancyTerms {
  readonly override: boolean;
  readonly amountMinor: bigint | null;
}
interface Audit {
  readonly action: string;
  readonly after: Readonly<Record<string, string>>;
}

export async function applyPositionTerms(
  tx: DbExecutor,
  ctx: RequestContext,
  input: {
    readonly positionId: string;
    readonly verticalId: string;
    readonly changeId: string;
    readonly from: PositionTerms;
    readonly to: PositionTerms;
    readonly reason: string;
    readonly audit: Audit;
    readonly supersededChangeId?: string | undefined;
    readonly now: Date;
  },
): Promise<void> {
  const { positionId, from, to, audit, supersededChangeId } = input;
  await setPositionBonus(
    tx,
    positionId,
    { bonusAmountMinor: to.amountMinor, bonusScheme: to.scheme },
    input.now,
  );
  await appendEvent(tx, ctx, {
    type: 'position.bonus_changed',
    subjectType: 'position',
    subjectId: positionId,
    verticalId: input.verticalId,
    sensitivity: 'BONUS',
    payload: {
      changeId: input.changeId,
      from: { amountMinor: money(from.amountMinor), scheme: from.scheme },
      to: { amountMinor: money(to.amountMinor), scheme: to.scheme },
      ...(supersededChangeId && { supersededChangeId }),
    },
    pii: { reason: input.reason },
  });
  await writeAudit(tx, ctx, {
    action: audit.action,
    entityType: 'position',
    entityId: positionId,
    before: {
      bonusAmountUsd: dollars(from.amountMinor),
      bonusScheme: from.scheme,
    },
    after: {
      bonusAmountUsd: dollars(to.amountMinor),
      bonusScheme: to.scheme,
      ...audit.after,
    },
  });
}

export async function applyVacancyTerms(
  tx: DbExecutor,
  ctx: RequestContext,
  input: {
    readonly vacancyId: string;
    readonly verticalId: string;
    readonly changeId: string;
    readonly from: VacancyTerms;
    readonly to: VacancyTerms;
    readonly eventReason: string | null;
    readonly audit: Audit;
    readonly supersededChangeId?: string | undefined;
  },
): Promise<void> {
  const { vacancyId, verticalId, from, to, audit, supersededChangeId } = input;
  await setVacancyBonus(tx, vacancyId, {
    bonusOverride: to.override,
    bonusAmountMinor: to.amountMinor,
  });
  await appendEvent(tx, ctx, {
    type: 'vacancy.bonus_changed',
    subjectType: 'vacancy',
    subjectId: vacancyId,
    verticalId,
    vacancyId,
    sensitivity: 'BONUS',
    payload: {
      changeId: input.changeId,
      from: { override: from.override, amountMinor: money(from.amountMinor) },
      to: { override: to.override, amountMinor: money(to.amountMinor) },
      ...(supersededChangeId && { supersededChangeId }),
    },
    ...(input.eventReason !== null && {
      pii: { reason: input.eventReason },
    }),
  });
  await writeAudit(tx, ctx, {
    action: audit.action,
    entityType: 'vacancy',
    entityId: vacancyId,
    before: {
      bonusOverride: from.override,
      bonusAmountUsd: dollars(from.amountMinor),
    },
    after: {
      bonusOverride: to.override,
      bonusAmountUsd: dollars(to.amountMinor),
      ...audit.after,
    },
  });
  await emitVacancyChange(tx, ctx, vacancyId, { verticalId }, 'updated');
}
