'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import CandidatePolygraphMessage from './candidate-polygraph-message';

export default function PolygraphCancellationDialog({
  scheduledAt,
  telegram,
  onClose,
  onCloseAutoFocus,
}: {
  scheduledAt: string;
  telegram: string | null;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useTranslations('applications.pipeline.cancellation');
  const common = useTranslations('common');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        data-replaces-stage-toast=""
        closeLabel={common('close')}
        onInteractOutside={(event) => event.preventDefault()}
        {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
      >
        <DialogTitle>{t('title')}</DialogTitle>
        <CandidatePolygraphMessage
          message={{ kind: 'CANCELLED', scheduledAt }}
          telegram={telegram}
          hideTitle
        />
        <DialogFooter>
          <Button type="button" className="h-11" onClick={onClose}>
            {common('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
