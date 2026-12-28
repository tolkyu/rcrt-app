'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { kyivDate } from '@/lib/kyiv-date';
import { offerSignersQuery } from '@/lib/queries/candidate-offer';
import { OfferFileButton } from './offer-file-button';
import { OfferWarnings } from './offer-warnings';
import { useOfferDialog, type OfferDialogProps } from './use-offer-dialog';
import { useOfferFile } from './use-offer-file';

type DateError = 'beforeLetterDate' | 'invalid';

export default function OfferLetterDialog({
  canPickSigner,
  ...props
}: OfferDialogProps & { canPickSigner: boolean }) {
  const t = useTranslations('applications.offer');
  const pipeline = useTranslations('applications.pipeline.error');
  const common = useTranslations('common');
  const id = useId();
  const dateRef = useRef<HTMLInputElement>(null);
  const [date, setDate] = useState(() => kyivDate(new Date()));
  const [refused, setRefused] = useState<DateError | null>(null);
  const [printable, setPrintable] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const signers = useQuery({
    ...offerSignersQuery(props.candidateId, props.applicationId),
    enabled: canPickSigner,
  });
  const files = useOfferFile(
    props.candidateId,
    props.applicationId,
    props.access,
  );
  const refuse = (error: DateError) => {
    setRefused(error);
    dateRef.current?.focus();
  };
  const dialog = useOfferDialog(props, 'FORM_LETTER', {
    onFieldErrors: (error) => {
      if (!(error instanceof ApiError)) return false;
      if (error.fieldErrors.some(({ code }) => code === 'unsupported_char')) {
        setPrintable(false);
        return true;
      }
      const issue = error.fieldErrors.find(
        ({ path }) =>
          path === 'body.letterDate' || path === 'body.terms.startDate',
      );
      if (!issue) return false;
      refuse(
        issue.code === 'before_letter_date' ? 'beforeLetterDate' : 'invalid',
      );
      return true;
    },
  });
  const { latest, target } = dialog;
  const list = signers.data?.items ?? [];
  const signerId = picked ?? list[0]?.id;
  const title = t(
    latest?.letter ? 'actions.FORM_LETTER_AGAIN' : 'actions.FORM_LETTER',
  );
  return (
    <PipelineFormDialog
      title={title}
      description={props.candidateName}
      consequence={[]}
      confirmLabel={title}
      initialFocus={dateRef}
      pending={dialog.pending}
      error={printable ? dialog.error : common('invalidChars')}
      confirmBlocked={dialog.blocked || (canPickSigner && !signerId)}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
      onConfirm={() => {
        if (!latest) return;
        const startDate = latest.terms?.startDate;
        if (date && startDate && startDate < date)
          return refuse('beforeLetterDate');
        setRefused(null);
        setPrintable(true);
        dialog.submit({
          path: 'letter',
          body: {
            expectedVersion: target.applicationVersion,
            offerId: latest.id,
            letterDate: date,
            ...(canPickSigner && signerId ? { signerId } : {}),
          },
        });
      }}
    >
      <OfferWarnings warnings={props.live.warnings} />
      <FormField
        id={`${id}-date`}
        label={t('fields.letterDate')}
        required
        error={
          refused === 'invalid'
            ? pipeline('invalid')
            : refused
              ? t(`errors.${refused}`)
              : undefined
        }
      >
        {(control) => (
          <Input
            {...control}
            ref={dateRef}
            type="date"
            min={kyivDate(new Date())}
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
      {canPickSigner && signers.isPending && (
        <Skeleton className="h-11 w-full rounded-lg" />
      )}
      {canPickSigner && signers.isError && !signers.data && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          {t('loadError')}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void signers.refetch()}
          >
            {common('retry')}
          </Button>
        </div>
      )}
      {list.length > 1 && (
        <FormField
          id={`${id}-signer`}
          label={t('fields.signer')}
          layout="group"
        >
          {(control) => (
            <RadioGroup
              {...control}
              disabled={dialog.pending}
              value={signerId ?? ''}
              onValueChange={setPicked}
            >
              {list.map((signer) => (
                <RadioGroupItem
                  key={signer.id}
                  id={`${id}-${signer.id}`}
                  value={signer.id}
                  label={signer.fullName}
                />
              ))}
            </RadioGroup>
          )}
        </FormField>
      )}
      <OfferFileButton files={files} target={{ kind: 'preview' }} />
    </PipelineFormDialog>
  );
}
