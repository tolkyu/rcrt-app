'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { BonusLaunch } from '@/lib/schemas/bonus';
import { toast } from '@/lib/toast';

export function BonusLaunchDialog({
  preview,
  onClose,
  onCloseAutoFocus,
}: {
  preview: BonusLaunch;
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
  const [forbidden, setForbidden] = useState(false);
  const lock = useRef(false);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() });

  const fail = async (failure: unknown) => {
    if (!(failure instanceof ApiError)) return setError(tNetwork('network'));
    switch (failure.code) {
      case 'BONUS_ALREADY_LAUNCHED':
        queryClient.setQueryData(queryKeys.bonusLaunch(), {
          launched: true,
          applicationCount: 0,
          positions: [],
        });
        onClose();
        await refresh();
        return toast.error(t('launch.alreadyLaunched'));
      case 'MFA_REQUIRED':
        return setMfa(true);
      case 'RATE_LIMITED':
        return setError(tPositions('rateLimited'));
      case 'FORBIDDEN':
        setForbidden(true);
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
    onSuccess: async (result) => {
      queryClient.setQueryData(queryKeys.bonusLaunch(), result);
      toast.success(t('launch.saved', { count: result.applicationCount }));
      onClose();
      await refresh();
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
      description={t('launch.confirm', { count: preview.applicationCount })}
      confirmLabel={t('launch.button')}
      pending={launch.isPending}
      confirmBlocked={mfa || forbidden}
      blockedReason={mfa ? tSettings('mfaRequired') : null}
      error={error}
      onConfirm={() => {
        if (lock.current || mfa || forbidden) return;
        lock.current = true;
        setError(null);
        launch.mutate();
      }}
    >
      <ul aria-label={t('launch.positions')} className="space-y-2 text-sm">
        {preview.positions.map((position) => (
          <li
            key={position.positionId}
            className="border-border rounded-lg border p-3 [overflow-wrap:anywhere]"
          >
            <span className="font-medium">{position.positionName}</span>
            <span className="text-muted-foreground block">
              {t('launch.positionCount', { count: position.applicationCount })}
            </span>
            {!position.hasAmount && (
              <span className="text-warning-text block font-medium">
                {t('launch.missingAmount')}
              </span>
            )}
          </li>
        ))}
      </ul>
      {mfa && (
        <MfaRequiredAlert
          message={tSettings('mfaRequired')}
          next="/settings/bonuses"
        />
      )}
      <span hidden data-replaces-stage-toast="" />
    </ConfirmDialog>
  );
}
