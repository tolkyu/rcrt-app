'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

export function CreatedStep({ fullName }: { fullName: string }) {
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
      className="bg-success-subtle text-success-text scroll-mt-20 rounded-lg p-4 text-sm font-medium [overflow-wrap:anywhere] outline-none"
    >
      {t('createdDescription', { name: fullName })}
    </div>
  );
}
