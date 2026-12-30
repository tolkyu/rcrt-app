'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useRef, useState } from 'react';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { ApiError } from '@/lib/api-client';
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
  const tSettings = useTranslations('settings');
  const query = useQuery(bonusLaunchQuery());
  const { data } = query;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  if (data?.launched && !open) return null;
  if (query.error instanceof ApiError && query.error.code === 'MFA_REQUIRED')
    return (
      <MfaRequiredAlert
        message={tSettings('mfaRequired')}
        next="/settings/bonuses"
      />
    );
  if (query.isError)
    return (
      <SectionError
        title={t('launch.loadError')}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  return (
    <div className="mb-4">
      <Button
        ref={trigger}
        variant="outline"
        disabled={!data || open}
        aria-busy={!data || open || undefined}
        className="h-auto min-h-11 w-full whitespace-normal sm:w-auto"
        onClick={() => setOpen(true)}
      >
        {t('launch.button')}
      </Button>
      {open && data && (
        <LoadBoundary
          fallback={null}
          onError={() => {
            toast.error(tStates('errorTitle'));
            setOpen(false);
          }}
        >
          <Suspense fallback={null}>
            <BonusLaunchDialog
              preview={data}
              onClose={() => setOpen(false)}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                const target = trigger.current;
                if (target && !target.disabled) target.focus();
                else document.getElementById('bonus-search')?.focus();
              }}
            />
          </Suspense>
        </LoadBoundary>
      )}
    </div>
  );
}
