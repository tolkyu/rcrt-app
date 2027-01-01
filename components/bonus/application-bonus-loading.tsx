'use client';
import { useTranslations } from 'next-intl';
export function ApplicationBonusLoading() {
  const t = useTranslations('candidates.bonus');
  return (
    <p
      role="status"
      className="text-muted-foreground bg-surface flex min-h-40 items-center rounded-xl border p-4 text-sm"
    >
      {t('loading')}
    </p>
  );
}
