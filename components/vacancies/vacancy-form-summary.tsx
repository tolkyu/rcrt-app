'use client';

import { useTranslations } from 'next-intl';
import type { FieldSummary } from '@/components/vacancies/use-field-summary';
import type { FeedbackModule } from '@/lib/vacancy-form-load';

/** The linked summary comes with the feedback chunk loaded on mount (PERF-04); until it is there, or when it failed, the count alone is announced. */
export function VacancyFormSummary({
  summary,
  feedback,
}: {
  summary: FieldSummary;
  feedback: FeedbackModule | null;
}) {
  const t = useTranslations('form');
  if (feedback) return <feedback.VacancyFormError summary={summary} />;
  if (summary.count < 1) return null;
  return (
    <div
      key={summary.attempt}
      role="alert"
      data-slot="form-error"
      className="bg-destructive-subtle text-error-text rounded-lg p-3 text-sm font-medium"
    >
      {t('errorSummary', { count: summary.count })}
    </div>
  );
}
