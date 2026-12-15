'use client';

import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { FormPageLayout } from '@/components/ui/form-page-layout';
import { FORM_COLUMN_WIDTH } from '@/components/ui/form-rail';
import type { LeaveGuardHandle } from '@/components/ui/use-leave-guard';
import type { StoredCandidate } from '@/lib/candidate-form';
import { CandidateFormFields } from './candidate-form-fields';
import { CandidateFormFooter } from './candidate-form-footer';
import { useCandidateEdit } from './use-candidate-edit';
import { candidateKeyDown } from './use-candidate-form';

export function CandidateEditForm({
  stored,
  actorId,
}: {
  stored: StoredCandidate;
  actorId: string;
}) {
  const t = useTranslations('candidates');
  const guard = useRef<LeaveGuardHandle>(null);
  const edit = useCandidateEdit(stored, guard, actorId);
  const { handle, results } = edit;
  const { isDirty } = handle.form.formState;
  const dirty = isDirty || handle.summaryDirty;
  const submit = () => void edit.submit();
  const href = `/candidates/${stored.id}`;
  return (
    <div className={FORM_COLUMN_WIDTH}>
      <FormPageLayout
        title={t('edit.title')}
        subtitle={edit.baseline.values.fullName}
        back={{ href, label: t('edit.back') }}
        dirty={!edit.done && dirty}
        guardRef={guard}
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={candidateKeyDown(submit)}
        footer={
          <CandidateFormFooter
            leaveHref={href}
            submitLabel={t('edit.submit')}
            pending={edit.pending}
            disabledReason={edit.stale ? t('edit.stale.saveReason') : undefined}
            onSubmit={submit}
          />
        }
      >
        {results && <results.CandidateFormSummary invalid={handle.invalid} />}
        {results && edit.stale && (
          <results.StaleAlert
            namespace="candidates.edit"
            dirty={dirty}
            busy={edit.pending}
            onReload={edit.reload}
          />
        )}
        <CandidateFormFields
          handle={handle}
          pending={edit.pending}
          initialSummary={edit.baseline.summary}
          summaryKey={edit.summaryKey}
          identity={null}
        />
        {results && edit.duplicate && (
          <results.ExactDuplicateAlert
            key={edit.duplicate.attempt}
            candidateId={edit.duplicate.candidateId}
          />
        )}
      </FormPageLayout>
    </div>
  );
}
