'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { lazy, useState } from 'react';
import { Button } from '@/components/ui/button';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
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

const AddToVacancyDialog = lazy(
  () => import('@/components/applications/add-to-vacancy-dialog'),
);

export function CandidateCreateForm({
  verticals,
  sourcers,
  initialVerticalId,
  actorId,
}: {
  verticals: readonly { id: string; name: string }[];
  sourcers: Readonly<Record<string, readonly SourcerOption[]>> | null;
  initialVerticalId: string;
  actorId: string;
}) {
  const t = useTranslations('candidates');
  const tAdd = useTranslations('applications.add');
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [defaults] = useState(() =>
    emptyCandidateForm(initialVerticalId, VACANCY_SALARY_CURRENCIES[0]),
  );
  const handle = useCandidateForm({
    defaultValues: defaults,
    initialSummary: null,
    sourcer: sourcers !== null,
  });
  const create = useCandidateCreate(handle, actorId);
  const { results, created } = create;
  const { isDirty } = handle.form.formState;
  const submit = () => void create.submit(false);
  return (
    <div className={FORM_COLUMN_WIDTH}>
      <FormPageLayout
        title={t(created ? 'create.created' : 'create.title')}
        subtitle={created ? undefined : t('create.subtitle')}
        back={{ href: '/candidates', label: t('card.back') }}
        dirty={!created && (isDirty || handle.summaryDirty)}
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={candidateKeyDown(submit)}
        footer={
          created ? (
            <>
              <Button
                variant="outline"
                className="h-11 md:h-10"
                onClick={() => setAdding(true)}
              >
                {t('create.addToVacancy')}
              </Button>
              <Button asChild className="h-11 md:h-10">
                <Link href={`/candidates/${created.id}`}>
                  {t('create.openCard')}
                </Link>
              </Button>
            </>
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
        {created ? (
          <>
            {results && <results.CreatedStep fullName={created.fullName} />}
            <LazyDialog
              open={adding}
              onFailed={() => setAdding(false)}
              failedMessage={tAdd('loadFailed')}
            >
              <AddToVacancyDialog
                candidate={created}
                onClose={() => setAdding(false)}
                onAdded={() => router.push(`/candidates/${created.id}`)}
              />
            </LazyDialog>
          </>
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
