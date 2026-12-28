'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import {
  OfferCommentField,
  useOfferComment,
} from '@/components/offer/offer-comment-field';
import { useOfferDate } from '@/components/offer/offer-terms';
import { ApiError } from '@/lib/api-client';
import { kyivDate } from '@/lib/kyiv-date';
import { addCalendarDays } from '@/server/domain/pipeline/working-days';
import { passLabel } from './pass-label';
import {
  useProbationDialog,
  type ProbationDialogProps,
} from './use-probation-dialog';

export default function PassDialog(props: ProbationDialogProps) {
  const t = useTranslations('applications.probation');
  const day = useOfferDate();
  const id = useId();
  const comment = useOfferComment();
  const [seenOn, setSeenOn] = useState(() => kyivDate(new Date()));
  const dialog = useProbationDialog(props, 'pass', (error) => {
    if (
      !(error instanceof ApiError) ||
      !error.fieldErrors.some(({ path }) => path === 'body.comment')
    )
      return false;
    comment.require();
    return true;
  });
  const { probation } = props.live;
  const progress = probation?.progress;
  const endsOn =
    probation && progress
      ? progress.phase === 'RUNNING'
        ? addCalendarDays(probation.startDate, progress.day - 1)
        : probation.plannedEndDate
      : null;
  const required = dialog.item?.commentRequired ?? false;
  const label = t(
    `actions.${passLabel(dialog.item ? props.live : props.opened)}`,
  );
  return (
    <PipelineFormDialog
      {...dialog.frame}
      title={label}
      consequence={[t('passConsequence')]}
      confirmLabel={label}
      onConfirm={() => {
        if (comment.focusIfInvalid()) return;
        const text = comment.value.trim();
        if (required && !text) return comment.require();
        const today = kyivDate(new Date());
        if (today !== seenOn) {
          setSeenOn(today);
          return dialog.rebase();
        }
        dialog.submit('probation/pass', text ? { comment: text } : {});
      }}
    >
      {endsOn && (
        <div role="status">
          <dl className="flex flex-wrap gap-x-2 text-sm">
            <dt className="text-muted-foreground-strong">{t('fields.end')}</dt>
            <dd className="font-medium">{day(endsOn)}</dd>
          </dl>
        </div>
      )}
      <OfferCommentField
        id={`${id}-comment`}
        comment={comment}
        required={required}
        readOnly={dialog.frame.pending}
      />
    </PipelineFormDialog>
  );
}
