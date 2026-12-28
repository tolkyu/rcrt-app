'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { FormField } from '@/components/ui/form-field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ApiError } from '@/lib/api-client';
import {
  declineCommentRequired,
  OFFER_DECLINE_REASON_CODES,
  type OfferDeclineReason,
} from '@/server/domain/offer/rules';
import { OfferCommentField, useOfferComment } from './offer-comment-field';
import { useOfferDialog, type OfferDialogProps } from './use-offer-dialog';

export default function OfferDeclineDialog(props: OfferDialogProps) {
  const t = useTranslations('applications.offer');
  const id = useId();
  const [reason, setReason] = useState<OfferDeclineReason>(
    OFFER_DECLINE_REASON_CODES[0],
  );
  const [reasonRefused, setReasonRefused] = useState(false);
  const comment = useOfferComment();
  const dialog = useOfferDialog(props, 'DECLINE', {
    pinned: true,
    onFieldErrors: (error) => {
      if (!(error instanceof ApiError)) return false;
      const paths = error.fieldErrors.map(({ path }) => path);
      if (paths.includes('body.reasonCode')) {
        setReasonRefused(true);
        return true;
      }
      if (
        error.fieldErrors.some(
          ({ path, code }) => path === 'body.comment' && code === 'required',
        )
      ) {
        comment.require();
        return true;
      }
      return false;
    },
  });
  const { latest, target } = dialog;
  const required = declineCommentRequired(reason);
  return (
    <PipelineFormDialog
      title={t('actions.DECLINE')}
      description={props.candidateName}
      consequence={[]}
      confirmLabel={t('actions.DECLINE')}
      tone="destructive"
      pending={dialog.pending}
      error={dialog.error}
      confirmBlocked={dialog.blocked}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
      onConfirm={() => {
        if (!latest || comment.focusIfInvalid()) return;
        const text = comment.value.trim();
        if (required && !text) return comment.require();
        dialog.submit({
          path: 'decline',
          body: {
            expectedVersion: target.applicationVersion,
            offerId: latest.id,
            reasonCode: reason,
            ...(text ? { comment: text } : {}),
          },
        });
      }}
    >
      <FormField
        id={`${id}-reason`}
        label={t('fields.declineReason')}
        layout="group"
        required
        error={reasonRefused ? t('errors.reasonRequired') : undefined}
      >
        {(control) => (
          <RadioGroup
            {...control}
            disabled={dialog.pending}
            value={reason}
            onValueChange={(value) => {
              const next = OFFER_DECLINE_REASON_CODES.find(
                (item) => item === value,
              );
              if (next) {
                setReason(next);
                setReasonRefused(false);
              }
            }}
          >
            {OFFER_DECLINE_REASON_CODES.map((item) => (
              <RadioGroupItem
                key={item}
                id={`${id}-${item}`}
                value={item}
                label={t(`declineReasons.${item}`)}
              />
            ))}
          </RadioGroup>
        )}
      </FormField>
      <OfferCommentField
        id={`${id}-comment`}
        comment={comment}
        required={required}
        readOnly={dialog.pending}
      />
    </PipelineFormDialog>
  );
}
