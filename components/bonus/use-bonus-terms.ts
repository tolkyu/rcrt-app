import { useFormatter, useTranslations } from 'next-intl';
import { bonusDollars } from '@/lib/bonus-amount';
import type { BonusChange } from '@/lib/schemas/bonus';

export function useBonusTerms() {
  const t = useTranslations('bonus');
  const format = useFormatter();
  const money = (minor: string | null) =>
    minor === null
      ? t('none')
      : format.number(Number(bonusDollars(minor)), {
          style: 'currency',
          currency: 'USD',
          currencyDisplay: 'code',
          minimumFractionDigits: 0,
          maximumFractionDigits: 0,
        });
  const proposed = ({
    mode,
    amountMinor,
  }: Pick<BonusChange, 'mode' | 'amountMinor'>) =>
    mode === 'INHERIT' ? t('vacancy.asPosition') : money(amountMinor);
  return { money, proposed };
}
