'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormPageLayout } from '@/components/ui/form-page-layout';
import { FORM_COLUMN_WIDTH } from '@/components/ui/form-rail';
import { FormAlert } from '@/components/vacancies/form-alert';
import { emptyCandidateForm } from '@/lib/candidate-form';
import { VACANCY_SALARY_CURRENCIES } from '@/lib/vacancy-options';
import type { SourcerOption } from '@/server/services/candidate-form';
import {
  ExactDuplicateAlert,
  PossibleDuplicatesPanel,
} from './candidate-duplicate-notices';
import { CandidateFormFields } from './candidate-form-fields';
import { CandidateFormFooter } from './candidate-form-footer';
import { CandidateFormSummary } from './candidate-form-summary';
import { CandidateIdentityFields } from './candidate-identity-fields';
import { useCandidateCreate } from './use-candidate-create';
import { candidateKeyDown, useCandidateForm } from './use-candidate-form';

function CreatedStep() {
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

export function CandidateCreateForm({
  verticals,
  sourcers,
  initialVerticalId,
}: {
  verticals: readonly { id: string; name: string }[];
  sourcers: Readonly<Record<string, readonly SourcerOption[]>> | null;
  initialVerticalId: string;
}) {
  const t = useTranslations('candidates');
  const [defaults] = useState(() =>
    emptyCandidateForm(initialVerticalId, VACANCY_SALARY_CURRENCIES[0]),
  );
  const handle = useCandidateForm({
    defaultValues: defaults,
    initialSummary: null,
    sourcer: sourcers !== null,
  });
  const create = useCandidateCreate(handle);
  const { isDirty } = handle.form.formState;
  const submit = () => void create.submit(false);
  return (
    <div className={FORM_COLUMN_WIDTH}>
      <FormPageLayout
        title={t('create.title')}
        subtitle={t('create.subtitle')}
        back={{ href: '/candidates', label: t('card.back') }}
        dirty={!create.createdId && (isDirty || handle.summaryDirty)}
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={candidateKeyDown(submit)}
        footer={
          create.createdId ? (
            <Button asChild className="h-11 md:h-10">
              <Link href={`/candidates/${create.createdId}`}>
                {t('create.keepInPool')}
              </Link>
            </Button>
          ) : (
            <CandidateFormFooter
              leaveHref="/candidates"
              submitLabel={t('create.submit')}
              pending={create.pending}
              onSubmit={submit}
            />
          )
        }
      >
        {create.createdId ? (
          <CreatedStep />
        ) : (
          <>
            <CandidateFormSummary invalid={handle.invalid} />
            {create.verticalGone && (
              <FormAlert>{t('form.verticalUnavailable')}</FormAlert>
            )}
            <CandidateFormFields
              handle={handle}
              pending={create.pending}
              initialSummary={null}
              identity={
                <CandidateIdentityFields
                  handle={handle}
                  verticals={verticals}
                  sourcers={sourcers}
                  pending={create.pending}
                />
              }
            />
            {create.duplicate && (
              <ExactDuplicateAlert
                key={create.duplicate.attempt}
                candidateId={create.duplicate.candidateId}
              />
            )}
            {create.matches.length > 0 && (
              <PossibleDuplicatesPanel
                items={create.matches}
                confirmLabel={t('dedupe.createAnyway')}
                pending={create.pending}
                onConfirm={() => void create.submit(true)}
              />
            )}
          </>
        )}
      </FormPageLayout>
    </div>
  );
}
