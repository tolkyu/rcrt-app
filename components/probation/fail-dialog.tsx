'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import {
  OfferCommentField,
  useOfferComment,
} from '@/components/offer/offer-comment-field';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ApiError } from '@/lib/api-client';
import { rejectionReasonsQuery } from '@/lib/queries/rejection-reasons';
import {
  useProbationDialog,
  type ProbationDialogProps,
} from './use-probation-dialog';

export default function FailDialog(props: ProbationDialogProps) {
  const t = useTranslations('applications.probation');
  const reasonsCopy = useTranslations('applications.pipeline.decline');
  const offer = useTranslations('applications.offer.errors');
  const common = useTranslations('common');
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const comment = useOfferComment();
  const reasons = useQuery(rejectionReasonsQuery('PROBATION_FAIL'));
  const [chosen, setChosen] = useState('');
  const [reasonRefused, setReasonRefused] = useState(false);
  const items = reasons.data?.items ?? [];
  const reason = items.find(({ code }) => code === chosen);
  const refuseReason = () => {
    setReasonRefused(true);
    group.current?.querySelector<HTMLElement>('[role=radio]')?.focus();
  };
  const dialog = useProbationDialog(props, 'fail', (error) => {
    if (!(error instanceof ApiError)) return false;
    const paths = error.fieldErrors.map(({ path }) => path);
    if (paths.includes('body.reasonCode')) {
      setChosen('');
      refuseReason();
      reasons.refetch().catch(() => undefined);
      return true;
    }
    if (!paths.includes('body.comment')) return false;
    comment.require();
    return true;
  });
  const required = Boolean(
    dialog.item?.commentRequired || reason?.requiresComment,
  );
  return (
    <PipelineFormDialog
      {...dialog.frame}
      title={t('actions.fail')}
      confirmLabel={t('actions.fail')}
      tone="destructive"
      confirmBlocked={dialog.frame.confirmBlocked || !reasons.data}
      onConfirm={() => {
        if (!reason) return refuseReason();
        if (comment.focusIfInvalid()) return;
        const text = comment.value.trim();
        if (required && !text) return comment.require();
        dialog.submit('probation/fail', {
          reasonCode: reason.code,
          ...(text ? { comment: text } : {}),
        });
      }}
    >
      {reasons.isError && !reasons.data ? (
        <div role="alert" className="text-error-text space-y-2 text-sm">
          <p>{reasonsCopy('reasonsFailed')}</p>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => void reasons.refetch()}
          >
            {common('retry')}
          </Button>
        </div>
      ) : !reasons.data ? (
        <p role="status" className="text-muted-foreground text-sm">
          {reasonsCopy('reasonsLoading')}
        </p>
      ) : (
        <FormField
          id={`${id}-reason`}
          label={t('fields.reason')}
          layout="group"
          required
          error={reasonRefused ? offer('reasonRequired') : undefined}
        >
          {(control) => (
            <RadioGroup
              {...control}
              ref={group}
              disabled={dialog.frame.pending}
              value={chosen}
              onValueChange={(value) => {
                setChosen(value);
                setReasonRefused(false);
              }}
            >
              {items.map(({ code, label }) => (
                <RadioGroupItem
                  key={code}
                  id={`${id}-${code}`}
                  value={code}
                  label={label}
                />
              ))}
            </RadioGroup>
          )}
        </FormField>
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
