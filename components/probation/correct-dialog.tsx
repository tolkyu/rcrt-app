'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import {
  OfferCommentField,
  useOfferComment,
} from '@/components/offer/offer-comment-field';
import { useOfferDate } from '@/components/offer/offer-terms';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api-client';
import { plannedEndDate } from '@/server/domain/probation/period';
import { addCalendarDays } from '@/server/domain/pipeline/working-days';
import {
  useProbationDialog,
  type ProbationDialogProps,
} from './use-probation-dialog';

type DateError =
  'required' | 'onlyEarlier' | 'beforeAcceptance' | 'beforeCreation';

const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

export default function CorrectDialog(props: ProbationDialogProps) {
  const t = useTranslations('applications.probation');
  const offer = useTranslations('applications.offer.errors');
  const form = useTranslations('candidates.form.errors');
  const day = useOfferDate();
  const id = useId();
  const dateRef = useRef<HTMLInputElement>(null);
  const comment = useOfferComment();
  const [date, setDate] = useState('');
  const [refused, setRefused] = useState<DateError | null>(null);
  const refuse = (error: DateError) => {
    setRefused(error);
    dateRef.current?.focus();
  };
  const dialog = useProbationDialog(props, 'correct', (error) => {
    if (!(error instanceof ApiError)) return false;
    if (error.code === 'PROBATION_EXTENSION_FORBIDDEN') {
      refuse('onlyEarlier');
      return true;
    }
    const issue = error.fieldErrors.find(
      ({ path }) => path === 'body.startDate',
    );
    if (issue) {
      refuse(
        issue.code === 'DATE_BEFORE_ACCEPTANCE'
          ? 'beforeAcceptance'
          : issue.code === 'DATE_BEFORE_APPLICATION'
            ? 'beforeCreation'
            : 'onlyEarlier',
      );
      return true;
    }
    if (!error.fieldErrors.some(({ path }) => path === 'body.comment'))
      return false;
    comment.require();
    return true;
  });
  const { probation, acceptedOn, createdOn } = props.live;
  const earliest = acceptedOn ?? createdOn;
  const message = {
    required: form('consentDate'),
    onlyEarlier: t('errors.onlyEarlier'),
    beforeAcceptance: offer('beforeAcceptance'),
    beforeCreation: t('errors.beforeCreation'),
  };
  const earlier =
    probation !== null && isIsoDate(date) && date < probation.startDate;
  return (
    <PipelineFormDialog
      {...dialog.frame}
      title={t('actions.correct')}
      confirmLabel={t('actions.correct')}
      initialFocus={dateRef}
      onConfirm={() => {
        if (!isIsoDate(date)) return refuse('required');
        if (!earlier) return refuse('onlyEarlier');
        if (date < earliest)
          return refuse(acceptedOn ? 'beforeAcceptance' : 'beforeCreation');
        if (comment.focusIfInvalid()) return;
        const text = comment.value.trim();
        if (!text) return comment.require();
        setRefused(null);
        dialog.submit('probation/correction', {
          startDate: date,
          comment: text,
        });
      }}
    >
      <FormField
        id={`${id}-date`}
        label={t('fields.start')}
        required
        error={refused ? message[refused] : undefined}
      >
        {(control) => (
          <Input
            {...control}
            ref={dateRef}
            type="date"
            min={earliest}
            max={
              probation ? addCalendarDays(probation.startDate, -1) : undefined
            }
            value={date}
            readOnly={dialog.frame.pending}
            onChange={(event) => {
              setDate(event.target.value);
              setRefused(null);
            }}
          />
        )}
      </FormField>
      <p role="status" className="text-sm font-medium">
        {earlier &&
          t('until', { date: day(plannedEndDate(date, probation.days)) })}
      </p>
      <OfferCommentField
        id={`${id}-comment`}
        comment={comment}
        required
        readOnly={dialog.frame.pending}
      />
    </PipelineFormDialog>
  );
}
