'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { VACANCY_DELETE_ACTIVE_MAX } from '@/lib/schemas/vacancy-delete';
import { DeleteDecisionFields } from './delete-decision-fields';
import { useDeleteVacancy } from './use-delete-vacancy';
import type { TeamDialogProps } from './use-team-write';

type Subject = Pick<VacancyDetail, 'id' | 'number' | 'title' | 'vertical'>;

export default function DeleteVacancyDialog({
  vacancy,
  preview,
  onClose,
  onCloseAutoFocus,
}: TeamDialogProps & { vacancy: Subject; preview: boolean }) {
  const t = useTranslations('vacancies.deleteDialog');
  const tTeam = useTranslations('vacancies.team');
  const state = useDeleteVacancy(vacancy, preview, () => onClose('closed'));
  const loadingId = useId();
  const fields = useRef<HTMLDivElement>(null);
  const blockedId = useId();
  const blocked = state.previewFailure === 'blocked';
  const unavailable =
    state.previewFailure !== null || state.preview === undefined;
  const denied =
    state.previewFailure === 'forbidden' ||
    state.previewFailure === 'gone' ||
    state.previewFailure === 'mfaRequired'
      ? state.previewFailure
      : null;
  const tooMany =
    (state.preview?.applications.length ?? 0) > VACANCY_DELETE_ACTIVE_MAX;
  const failure = denied ?? state.failure ?? (tooMany ? 'tooMany' : null);
  const message =
    failure !== null
      ? t(`error.${failure}`)
      : state.previewFailure !== null && !blocked
        ? t('loadFailed')
        : null;
  useEffect(() => {
    if (state.revoked) onClose(null);
  }, [state.revoked, onClose]);
  return (
    <ConfirmDialog
      open
      tone="destructive"
      onOpenChange={(open) => {
        if (!open) onClose(null);
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('title')}
      description={tTeam('dialogHeader', {
        number: vacancy.number,
        title: vacancy.title,
        vertical: vacancy.vertical.name,
      })}
      clampDescription
      consequence={[t('irreversible')]}
      confirmLabel={t('confirm')}
      cancelLabel={t('keep')}
      pending={state.pending}
      error={message}
      confirmBlocked={
        unavailable ||
        state.blocker !== null ||
        blocked ||
        state.failure === 'blocked' ||
        failure === 'tooMany'
      }
      blockedReason={state.blocker && t(`blocker.${state.blocker}`)}
      blockedById={blocked ? blockedId : state.loading ? loadingId : undefined}
      onConfirm={() => {
        const wrong = fields.current?.querySelector<HTMLElement>(
          'textarea[aria-invalid="true"]',
        );
        if (wrong) wrong.focus();
        else state.submit();
      }}
    >
      {state.loading && (
        <p
          id={loadingId}
          role="status"
          className="text-muted-foreground-strong text-sm"
        >
          {t('loading')}
        </p>
      )}
      {blocked && (
        <p id={blockedId} role="alert" className="text-sm font-medium">
          {t('blocked')}
        </p>
      )}
      {state.previewFailure !== null && !blocked && denied === null && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => void state.reloadPreview()}
        >
          {t('retry')}
        </Button>
      )}
      {state.preview && (
        <div ref={fields}>
          <DeleteDecisionFields
            preview={state.preview}
            draft={state.draft}
            disabled={state.pending}
            refused={state.refused}
            onChange={state.setDraft}
          />
        </div>
      )}
    </ConfirmDialog>
  );
}
