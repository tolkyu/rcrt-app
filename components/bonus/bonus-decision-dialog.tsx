'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ApiError, apiRequest } from '@/lib/api-client';
import { BONUS_REASON_MAX, BONUS_SCHEMES } from '@/lib/bonus-options';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';
import { isoDay } from './bonus-day';
import type { BonusDecision } from './bonus-decision';

type Scheme = (typeof BONUS_SCHEMES)[number];

export function BonusDecisionDialog({
  decision: { action, request },
  onClose,
  onCloseAutoFocus,
}: {
  decision: BonusDecision;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('bonus');
  const tSaving = useTranslations('settings.common');
  const tSettings = useTranslations('settings');
  const tPositions = useTranslations('positions.errors');
  const tNetwork = useTranslations('vacancies.draft.close.error');
  const tRouting = useTranslations('applications.routing');
  const queryClient = useQueryClient();
  const [needsScheme, setNeedsScheme] = useState(
    action === 'approve' && request.needsScheme,
  );
  const [scheme, setScheme] = useState<Scheme | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mfa, setMfa] = useState(false);
  const lock = useRef(false);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() }),
      ...(request.vacancyId
        ? [
            queryClient.invalidateQueries({
              queryKey: queryKeys.vacancy(request.vacancyId),
            }),
          ]
        : []),
    ]);

  const closeWith = async (message: string) => {
    await refresh();
    toast.error(message);
    onClose();
  };

  const fail = async (failure: unknown) => {
    if (!(failure instanceof ApiError)) return setError(tNetwork('network'));
    switch (failure.code) {
      case 'BONUS_REQUEST_DECIDED':
        return closeWith(t('request.errors.decided'));
      case 'NOT_FOUND':
        return closeWith(tPositions('notFound'));
      case 'VACANCY_NOT_OPEN':
        return closeWith(tRouting('vacancyClosed'));
      case 'BONUS_REQUEST_STALE':
        void refresh();
        return setError(t('stale'));
      case 'BONUS_CHANGE_TOO_SOON': {
        const day = failure.details.nextChangeOn;
        return setError(
          day ? t('limit', { date: isoDay(day) }) : tSaving('saveFailed'),
        );
      }
      case 'POSITION_SCHEME_MISSING':
        return setError(t('errors.schemeMissing'));
      case 'VALIDATION_FAILED':
        if (failure.fieldErrors.some(({ path }) => path === 'body.scheme'))
          return setNeedsScheme(true);
        return setError(tSaving('saveFailed'));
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

  const save = useMutation({
    networkMode: 'always',
    mutationFn: (body: { scheme?: Scheme; reason?: string }) =>
      apiRequest(`/bonus/changes/${encodeURIComponent(request.id)}/${action}`, {
        method: 'POST',
        body,
        schema: async () =>
          (await import('@/lib/schemas/bonus')).bonusChangeSchema,
      }),
    onSuccess: async () => {
      await refresh();
      if (action === 'approve') toast.success(t('saved'));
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
      title={t(`request.${action}`)}
      description={request.summary}
      confirmLabel={t(`request.${action}`)}
      pending={save.isPending}
      {...(action === 'decline' && {
        reason: {
          label: t('request.commentLabel'),
          maxLength: BONUS_REASON_MAX,
        },
      })}
      confirmBlocked={needsScheme && scheme === null}
      blockedReason={needsScheme && scheme === null ? t('errors.scheme') : null}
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
      onConfirm={(reason) => {
        if (lock.current) return;
        lock.current = true;
        setError(null);
        setMfa(false);
        save.mutate(
          action === 'decline'
            ? { reason }
            : needsScheme && scheme
              ? { scheme }
              : {},
        );
      }}
    >
      <span hidden data-replaces-stage-toast="" />
      {needsScheme && (
        <FormField
          id="bonus-decision-scheme"
          label={t('schemeLabel')}
          layout="group"
          required
        >
          {(control) => (
            <RadioGroup
              {...control}
              value={scheme ?? ''}
              onValueChange={(value) =>
                setScheme(
                  BONUS_SCHEMES.find((option) => option === value) ?? null,
                )
              }
            >
              {BONUS_SCHEMES.map((value) => (
                <RadioGroupItem
                  key={value}
                  id={`bonus-decision-${value}`}
                  value={value}
                  label={t(`scheme.${value}`)}
                />
              ))}
            </RadioGroup>
          )}
        </FormField>
      )}
    </ConfirmDialog>
  );
}
