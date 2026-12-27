'use client';

import { useRouter } from 'next/navigation';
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
}: {
  scheduledAt: string;
  telegram: string | null;
  onClose: () => void;
}) {
  const t = useTranslations('applications.pipeline.cancellation');
  const common = useTranslations('common');
  const router = useRouter();
  const leave = () => {
    onClose();
    router.push('/candidates');
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) leave();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        closeLabel={common('close')}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogTitle>{t('title')}</DialogTitle>
        <CandidatePolygraphMessage
          message={{ kind: 'CANCELLED', scheduledAt }}
          telegram={telegram}
          hideTitle
        />
        <DialogFooter>
          <Button type="button" className="h-11" onClick={leave}>
            {common('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
