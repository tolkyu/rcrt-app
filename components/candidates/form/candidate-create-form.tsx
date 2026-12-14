'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormPageLayout } from '@/components/ui/form-page-layout';
import { FORM_COLUMN_WIDTH } from '@/components/ui/form-rail';
import { emptyCandidateForm } from '@/lib/candidate-form';
import { VACANCY_SALARY_CURRENCIES } from '@/lib/vacancy-options';
import type { SourcerOption } from '@/server/services/candidate-form';
import { CandidateFormFields } from './candidate-form-fields';
import { CandidateFormFooter } from './candidate-form-footer';
import { CandidateIdentityFields } from './candidate-identity-fields';
import { useCandidateCreate } from './use-candidate-create';
import { candidateKeyDown, useCandidateForm } from './use-candidate-form';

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
  const { results } = create;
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
          results && <results.CreatedStep />
        ) : (
          <>
            {results && (
              <results.CandidateFormSummary invalid={handle.invalid} />
            )}
            {results && create.verticalGone && <results.VerticalGoneAlert />}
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
            {results && create.duplicate && (
              <results.ExactDuplicateAlert
                key={create.duplicate.attempt}
                candidateId={create.duplicate.candidateId}
              />
            )}
            {results && create.matches.length > 0 && (
              <results.PossibleDuplicatesPanel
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
