'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';

export function BonusLaunchDialog({
  count,
  onClose,
  onCloseAutoFocus,
}: {
  count: number;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('bonus');
  const tSaving = useTranslations('settings.common');
  const tSettings = useTranslations('settings');
  const tPositions = useTranslations('positions.errors');
  const tNetwork = useTranslations('vacancies.draft.close.error');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [mfa, setMfa] = useState(false);
  const lock = useRef(false);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() });

  const fail = async (failure: unknown) => {
    if (!(failure instanceof ApiError)) return setError(tNetwork('network'));
    switch (failure.code) {
      case 'BONUS_ALREADY_LAUNCHED':
        await refresh();
        toast.error(t('stale'));
        return onClose();
      case 'MFA_REQUIRED':
        return setMfa(true);
      case 'RATE_LIMITED':
        return setError(tPositions('rateLimited'));
      case 'FORBIDDEN':
        return setError(tPositions('forbidden'));
      default:
        return setError(tSaving('saveFailed'));
    }
  };

  const launch = useMutation({
    networkMode: 'always',
    mutationFn: () =>
      apiRequest('/bonus/launch', {
        method: 'POST',
        body: { confirm: true },
        schema: async () =>
          (await import('@/lib/schemas/bonus')).bonusLaunchSchema,
      }),
    onSuccess: async () => {
      await refresh();
      toast.success(t('saved'));
      onClose();
    },
    onError: async (failure) => {
      await fail(failure);
      lock.current = false;
    },
  });

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('launch.button')}
      description={t('launch.confirm', { count })}
      confirmLabel={t('launch.button')}
      pending={launch.isPending}
      error={
        mfa ? (
          <MfaRequiredAlert
            message={tSettings('mfaRequired')}
            next="/settings/bonuses"
          />
        ) : (
          error
        )
      }
      onConfirm={() => {
        if (lock.current) return;
        lock.current = true;
        setError(null);
        setMfa(false);
        launch.mutate();
      }}
    >
      <span hidden data-replaces-stage-toast="" />
    </ConfirmDialog>
  );
}
