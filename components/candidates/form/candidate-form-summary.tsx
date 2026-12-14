'use client';

import { useTranslations } from 'next-intl';
import { FormError } from '@/components/ui/form-error';
import {
  candidateFieldId,
  type CandidateFormField,
} from '@/lib/candidate-form';
import type { CandidateInvalid } from './use-candidate-form';

const LABEL_KEYS = {
  verticalId: 'vertical',
  sourcerId: 'sourcer',
  fullName: 'fullName',
  sourceChannel: 'source',
  tags: 'tags',
  email: 'email',
  phone: 'phone',
  telegram: 'telegram',
  linkedinUrl: 'linkedin',
  portfolio: 'portfolio',
  location: 'location',
  currentCompany: 'currentCompany',
  currentTitle: 'currentTitle',
  salaryAmount: 'expectedSalary',
  salaryCurrency: 'currency',
  summary: 'summary',
  consentGivenOn: 'consentDate',
} as const satisfies Record<CandidateFormField, string>;

export function CandidateFormSummary({
  invalid,
}: {
  invalid: CandidateInvalid;
}) {
  const t = useTranslations('candidates.form');
  return (
    <FormError
      count={invalid.fields.length}
      attempt={invalid.attempt}
      links={invalid.fields.map((field) => ({
        id: candidateFieldId(field),
        label: t(LABEL_KEYS[field]),
      }))}
    />
  );
}
