import type { DbExecutor } from '../../db';
import { resolveVacancyBonus } from '../../domain/bonus/terms';
import {
  isBonusLaunched,
  lockPositionBonusTerms,
  lockVacancyBonusSource,
} from '../../repositories/application-bonus';

const UNFIXED = {
  bonusAmountMinor: null,
  bonusScheme: null,
  bonusFixedAt: null,
};

export async function fixedBonusFor(
  tx: DbExecutor,
  vacancyId: string,
  now: Date,
) {
  if (!(await isBonusLaunched(tx))) return UNFIXED;
  const source = await lockVacancyBonusSource(tx, vacancyId);
  const catalog = source.positionId
    ? await lockPositionBonusTerms(tx, source.positionId)
    : { amountMinor: null, scheme: null };
  const terms = resolveVacancyBonus(catalog, source);
  return {
    bonusAmountMinor: terms?.amountMinor ?? null,
    bonusScheme: terms?.scheme ?? null,
    bonusFixedAt: now,
  };
}
