'use client';

import { useId, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

export function VacancyCandidatesFrame({
  action,
  children,
}: {
  action?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations('vacancies.candidates');
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="text-sm font-semibold">
          {t('title')}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
