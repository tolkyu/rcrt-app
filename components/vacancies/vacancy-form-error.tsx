'use client';

import { useTranslations } from 'next-intl';
import { FormError } from '@/components/ui/form-error';
import type { FieldSummary } from '@/components/vacancies/use-field-summary';
import { VACANCY_FIELD_IDS, type VacancyFormField } from '@/lib/vacancy-form';

/** Keys of `vacancyForm` that name each field in the submit summary; the three salary fields share one label. */
export const VACANCY_FIELD_LABEL_KEYS = {
  verticalId: 'vertical.label',
  positionId: 'position.label',
  title: 'titleField.label',
  headcount: 'headcount.label',
  teamLeadId: 'teamLead.label',
  seniority: 'seniority.label',
  workFormat: 'workFormat.label',
  employmentType: 'employmentType.label',
  location: 'location.label',
  salaryMin: 'salary.legend',
  salaryMax: 'salary.legend',
  salaryCurrency: 'salary.legend',
  probationDays: 'probation.label',
} as const satisfies Record<VacancyFormField, string>;

/** The submit summary of both vacancy forms, naming the invalid fields as links that focus them. */
export function VacancyFormError({ summary }: { summary: FieldSummary }) {
  const t = useTranslations('vacancyForm');
  const seen = new Set<string>();
  const links = summary.fields.flatMap((field) => {
    const label = t(VACANCY_FIELD_LABEL_KEYS[field]);
    if (seen.has(label)) return [];
    seen.add(label);
    return [{ id: VACANCY_FIELD_IDS[field], label }];
  });
  return (
    <FormError count={summary.count} attempt={summary.attempt} links={links} />
  );
}
