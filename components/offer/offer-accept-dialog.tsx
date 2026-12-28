'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api-client';
import { kyivDate } from '@/lib/kyiv-date';
import { OfferWarnings } from './offer-warnings';
import { useOfferDialog, type OfferDialogProps } from './use-offer-dialog';

type StartError = 'startDateRequired' | 'beforeLetterDate' | 'beforeAcceptance';

export default function OfferAcceptDialog(props: OfferDialogProps) {
  const t = useTranslations('applications.offer');
  const id = useId();
  const startRef = useRef<HTMLInputElement>(null);
  const planned = props.opened.versions[0]?.terms?.startDate ?? '';
  const [date, setDate] = useState(planned);
  const [refused, setRefused] = useState<StartError | null>(() =>
    planned && planned < kyivDate(new Date()) ? 'beforeAcceptance' : null,
  );
  const refuse = (error: StartError) => {
    setRefused(error);
    startRef.current?.focus();
  };
  const dialog = useOfferDialog(props, 'ACCEPT', {
    pinned: true,
    onFieldErrors: (error) => {
      if (!(error instanceof ApiError)) return false;
      const issue = error.fieldErrors.find(
        ({ path }) => path === 'body.confirmedStartDate',
      );
      if (!issue) return false;
      refuse(
        issue.code === 'before_letter_date'
          ? 'beforeLetterDate'
          : issue.code === 'date_in_past'
            ? 'beforeAcceptance'
            : 'startDateRequired',
      );
      return true;
    },
  });
  const { latest, target } = dialog;
  const letterDate = latest?.letter?.letterDate;
  const today = kyivDate(new Date());
  const min = letterDate && letterDate > today ? letterDate : today;
  return (
    <PipelineFormDialog
      title={t('actions.ACCEPT')}
      description={props.candidateName}
      consequence={[]}
      confirmLabel={t('actions.ACCEPT')}
      initialFocus={startRef}
      pending={dialog.pending}
      error={dialog.error}
      confirmBlocked={dialog.blocked}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
      onConfirm={() => {
        if (!latest) return;
        if (!date) return refuse('startDateRequired');
        if (letterDate && date < letterDate) return refuse('beforeLetterDate');
        if (date < kyivDate(new Date())) return refuse('beforeAcceptance');
        setRefused(null);
        dialog.submit({
          path: 'accept',
          body: {
            expectedVersion: target.applicationVersion,
            offerId: latest.id,
            confirmedStartDate: date,
          },
        });
      }}
    >
      <OfferWarnings warnings={props.live.warnings} />
      <FormField
        id={`${id}-start`}
        label={t('fields.confirmedStartDate')}
        required
        error={refused ? t(`errors.${refused}`) : undefined}
      >
        {(control) => (
          <Input
            {...control}
            ref={startRef}
            type="date"
            min={min}
            max="2100-12-31"
            value={date}
            readOnly={dialog.pending}
            onChange={(event) => {
              setDate(event.target.value);
              setRefused(null);
            }}
          />
        )}
      </FormField>
    </PipelineFormDialog>
  );
}
