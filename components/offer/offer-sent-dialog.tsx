'use client';

import { useTranslations } from 'next-intl';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { useOfferDate } from './offer-terms';
import { useOfferDialog, type OfferDialogProps } from './use-offer-dialog';

export default function OfferSentDialog(props: OfferDialogProps) {
  const t = useTranslations('applications.offer');
  const day = useOfferDate();
  const dialog = useOfferDialog(props, 'MARK_SENT', { pinned: true });
  const { latest, target } = dialog;
  const validThrough = latest?.letter?.validThrough;
  return (
    <PipelineFormDialog
      title={t('actions.MARK_SENT')}
      description={props.candidateName}
      consequence={
        validThrough
          ? [t('notes.sentConfirm', { date: day(validThrough) })]
          : []
      }
      confirmLabel={t('actions.MARK_SENT')}
      pending={dialog.pending}
      error={dialog.error}
      confirmBlocked={dialog.blocked}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
      onConfirm={() => {
        if (latest)
          dialog.submit({
            path: 'sent',
            body: {
              expectedVersion: target.applicationVersion,
              offerId: latest.id,
            },
          });
      }}
    >
      {null}
    </PipelineFormDialog>
  );
}
