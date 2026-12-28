'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { useOfferDate } from '@/components/offer/offer-terms';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api-client';
import { kyivDate } from '@/lib/kyiv-date';
import { plannedEndDate } from '@/server/domain/probation/period';
import {
  useProbationDialog,
  type ProbationDialogProps,
} from './use-probation-dialog';

type DateError = 'required' | 'inFuture' | 'beforeAcceptance';

const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

export default function FirstDayDialog(props: ProbationDialogProps) {
  const t = useTranslations('applications.probation');
  const offer = useTranslations('applications.offer');
  const day = useOfferDate();
  const id = useId();
  const dateRef = useRef<HTMLInputElement>(null);
  const [today] = useState(() => kyivDate(new Date()));
  const [date, setDate] = useState(() => {
    const planned = props.opened.plannedFirstDay;
    return planned && planned < today ? planned : today;
  });
  const [refused, setRefused] = useState<DateError | null>(null);
  const refuse = (error: DateError) => {
    setRefused(error);
    dateRef.current?.focus();
  };
  const dialog = useProbationDialog(props, 'confirmFirstDay', (error) => {
    if (!(error instanceof ApiError)) return false;
    const issue = error.fieldErrors.find(
      ({ path }) => path === 'body.startDate',
    );
    if (!issue) return false;
    refuse(
      issue.code === 'DATE_IN_FUTURE'
        ? 'inFuture'
        : issue.code === 'DATE_BEFORE_ACCEPTANCE'
          ? 'beforeAcceptance'
          : 'required',
    );
    return true;
  });
  const message = {
    required: offer('errors.startDateRequired'),
    inFuture: t('errors.dateInFuture'),
    beforeAcceptance: offer('errors.beforeAcceptance'),
  };
  const days = props.live.plannedDays;
  return (
    <PipelineFormDialog
      title={t('actions.confirmFirstDay')}
      description={props.candidateName}
      consequence={[]}
      confirmLabel={t('actions.confirmFirstDay')}
      initialFocus={dateRef}
      pending={dialog.pending}
      error={dialog.failure && <PipelineError failure={dialog.failure} />}
      confirmBlocked={dialog.blocked}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
      onConfirm={() => {
        if (!isIsoDate(date)) return refuse('required');
        if (date > today) return refuse('inFuture');
        setRefused(null);
        dialog.submit('first-day', { startDate: date });
      }}
    >
      {props.live.placesTaken && (
        <p className="bg-warning-subtle text-warning-text rounded-lg p-3 text-sm">
          {t('placesTaken')}
        </p>
      )}
      <FormField
        id={`${id}-date`}
        label={t('fields.firstDay')}
        required
        error={refused ? message[refused] : undefined}
      >
        {(control) => (
          <Input
            {...control}
            ref={dateRef}
            type="date"
            max={today}
            value={date}
            readOnly={dialog.pending}
            onChange={(event) => {
              setDate(event.target.value);
              setRefused(null);
            }}
          />
        )}
      </FormField>
      {days !== null && (
        <div className="text-sm">
          <dl className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground-strong">
              {offer('fields.probationDays')}
            </dt>
            <dd>{days}</dd>
          </dl>
          <p role="status" className="font-medium">
            {isIsoDate(date) &&
              t('until', { date: day(plannedEndDate(date, days)) })}
          </p>
        </div>
      )}
    </PipelineFormDialog>
  );
}
