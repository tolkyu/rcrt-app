'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { bonusLaunchQuery } from '@/lib/queries/bonus';
import { toast } from '@/lib/toast';

const BonusLaunchDialog = lazy(() =>
  import('./bonus-launch-dialog').then((module) => ({
    default: module.BonusLaunchDialog,
  })),
);

export function BonusLaunch() {
  const t = useTranslations('bonus');
  const tStates = useTranslations('states');
  const { data } = useQuery(bonusLaunchQuery());
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  if (!data || data.launched) return null;
  return (
    <div className="mb-4">
      <Button
        ref={trigger}
        variant="outline"
        className="h-auto min-h-11 w-full whitespace-normal sm:w-auto"
        onClick={() => setOpen(true)}
      >
        {t('launch.button')}
      </Button>
      {open && (
        <LoadBoundary
          fallback={null}
          onError={() => {
            toast.error(tStates('errorTitle'));
            setOpen(false);
          }}
        >
          <Suspense fallback={null}>
            <BonusLaunchDialog
              count={data.applicationCount}
              onClose={() => setOpen(false)}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                trigger.current?.focus();
              }}
            />
          </Suspense>
        </LoadBoundary>
      )}
    </div>
  );
}
