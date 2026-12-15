'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormAlert } from '@/components/vacancies/form-alert';

export function StaleAlert({
  dirty,
  busy,
  onReload,
  namespace = 'vacancyForm.edit',
}: {
  dirty: boolean;
  busy: boolean;
  onReload: () => void;
  namespace?: 'vacancyForm.edit' | 'candidates.edit';
}) {
  const t = useTranslations(namespace);
  const [asking, setAsking] = useState(false);
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alert.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <>
      <div ref={alert} className="scroll-mt-20">
        <FormAlert
          tone="warning"
          action={
            <Button
              type="button"
              variant="outline"
              className="h-11 max-sm:w-full md:h-10"
              aria-disabled={busy || undefined}
              onClick={() => {
                if (busy) return;
                if (dirty) setAsking(true);
                else onReload();
              }}
            >
              {t('stale.reload')}
            </Button>
          }
        >
          <strong className="block">{t('toast.stale')}</strong>
          {t('toast.staleDescription')}
        </FormAlert>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="destructive"
        title={t('stale.confirmTitle')}
        description={t('stale.confirmDescription')}
        confirmLabel={t('stale.confirmAction')}
        cancelLabel={t('stale.confirmStay')}
        onConfirm={() => {
          setAsking(false);
          onReload();
        }}
      />
    </>
  );
}
