'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

export function CreatedStep() {
  const t = useTranslations('candidates.create');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="status"
      className="bg-success-subtle text-success-text scroll-mt-20 rounded-lg p-4 outline-none"
    >
      <h2 className="text-base font-semibold">{t('created')}</h2>
      <p className="mt-1 text-sm">{t('createdDescription')}</p>
    </div>
  );
}
