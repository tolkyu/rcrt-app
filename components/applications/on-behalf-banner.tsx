'use client';

import { useTranslations } from 'next-intl';

export function OnBehalfBanner({ name }: { name: string | null | undefined }) {
  const t = useTranslations('applications.pipeline.onBehalf');
  return (
    <p
      data-testid="on-behalf-banner"
      className="bg-info-subtle text-info-text rounded-lg p-3 text-sm"
    >
      {name ? t('bannerNamed', { name }) : t('banner')}
    </p>
  );
}
