'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';

export default function CancellationDialog({
  children,
  onClose,
  onCloseAutoFocus,
}: {
  children: ReactNode;
  onClose: () => void;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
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
        {children}
        <DialogFooter>
          <Button type="button" className="h-11" onClick={onClose}>
            {common('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
