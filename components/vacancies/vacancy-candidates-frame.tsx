'use client';

import { useId, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

export function VacancyCandidatesFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('vacancies.candidates');
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-4">
      <h2 id={titleId} className="text-sm font-semibold">
        {t('title')}
      </h2>
      {children}
    </section>
  );
}
