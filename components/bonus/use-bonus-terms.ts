import { useTranslations } from 'next-intl';
import { formatBonusDollars } from '@/lib/bonus-amount';
import type { BonusChange } from '@/lib/schemas/bonus';

export function useBonusTerms() {
  const t = useTranslations('bonus');
  const money = (minor: string | null) =>
    minor === null
      ? t('none')
      : t('amount', { amount: formatBonusDollars(minor) });
  const proposed = ({
    mode,
    amountMinor,
  }: Pick<BonusChange, 'mode' | 'amountMinor'>) =>
    mode === 'INHERIT' ? t('vacancy.asPosition') : money(amountMinor);
  return { money, proposed };
}
