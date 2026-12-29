'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { ApiError, apiRequest } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import { bonusDollars, parseBonusDollars } from '@/lib/bonus-amount';
import { BONUS_SCHEMES } from '@/lib/bonus-options';
import { bonusPositionsQuery } from '@/lib/queries/bonus';
import { queryKeys } from '@/lib/query-keys';
import { refusedTexts } from '@/lib/reason-refusals';
import type { BonusChange, CreateBonusChangeInput } from '@/lib/schemas/bonus';
import { toast } from '@/lib/toast';
import {
  AmountField,
  DialogBanner,
  ReasonField,
  reasonProblem,
  type ReasonProblem,
} from './bonus-dialog-parts';
import { BonusValue, type BonusPosition } from './bonus-position-rows';

type Scheme = (typeof BONUS_SCHEMES)[number];
type Banner =
  | 'stale'
  | 'unchanged'
  | 'forbidden'
  | 'rateLimited'
  | 'offline'
  | 'failed'
  | 'requestPending'
  | 'mfa';
interface Errors {
  readonly amount?: boolean;
  readonly scheme?: boolean;
  readonly reason?: ReasonProblem;
}

const isScheme = (value: string): value is Scheme =>
  BONUS_SCHEMES.some((scheme) => scheme === value);

const fieldsOf = (position: BonusPosition) => ({
  amount:
    position.amountMinor === null
      ? ''
      : bonusDollars(position.amountMinor).toString(),
  scheme: position.amountMinor === null ? null : position.scheme,
});

export function BonusPositionDialog({
  target,
  request,
  onClose,
  onCloseAutoFocus,
}: {
  target: BonusPosition;
  request: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('bonus');
  const tCommon = useTranslations('common');
  const tSettings = useTranslations('settings');
  const tSaving = useTranslations('settings.common');
  const tPlaces = useTranslations('settings.polygraphPlaces');
  const tPositions = useTranslations('positions.errors');
  const tNetwork = useTranslations('vacancies.draft.close.error');
  const queryClient = useQueryClient();
  const [base, setBase] = useState(target);
  const [amount, setAmount] = useState(() => fieldsOf(target).amount);
  const [scheme, setScheme] = useState(() => fieldsOf(target).scheme);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [refused, setRefused] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [keys] = useState(() => createAttemptKeys());
  const [reasonRef, chars] = useReasonChars(reason, refused);
  const amountRef = useRef<HTMLInputElement>(null);
  const schemeRef = useRef<HTMLButtonElement>(null);
  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const parsed = parseBonusDollars(amount);
  const unchanged =
    base.amountMinor !== null &&
    parsed === base.amountMinor &&
    (request || scheme === base.scheme);
  const initial = fieldsOf(base);
  const dirty =
    amount !== initial.amount || scheme !== initial.scheme || reason !== '';

  const adoptStored = async () => {
    try {
      await queryClient.refetchQueries(
        { queryKey: queryKeys.bonusPositions() },
        { throwOnError: true },
      );
    } catch {
      return false;
    }
    const fresh = queryClient
      .getQueryData(bonusPositionsQuery().queryKey)
      ?.items.find((item) => item.id === base.id);
    if (!fresh || !mounted.current) return false;
    const next = fieldsOf(fresh);
    setAmount((current) =>
      current === initial.amount ? next.amount : current,
    );
    setScheme((current) =>
      current === initial.scheme ? next.scheme : current,
    );
    setBase(fresh);
    return true;
  };

  const refuseFields = (error: ApiError, body: CreateBonusChangeInput) => {
    const paths = new Set(error.fieldErrors.map((field) => field.path));
    const text = refusedTexts(error, body).reason;
    if (text !== undefined) setRefused(text);
    const found: Errors = {
      amount: paths.has('body.amountMinor'),
      scheme: paths.has('body.scheme'),
    };
    setErrors(found);
    if (found.amount) amountRef.current?.focus();
    else if (found.scheme) schemeRef.current?.focus();
    else if (text === undefined) setBanner('failed');
  };

  const fail = async (error: unknown, body: CreateBonusChangeInput) => {
    if (!(error instanceof ApiError)) return setBanner('offline');
    switch (error.code) {
      case 'STALE_STATE':
        return setBanner((await adoptStored()) ? 'stale' : 'failed');
      case 'NOTHING_CHANGED':
        await adoptStored();
        return setBanner('unchanged');
      case 'BONUS_REQUEST_PENDING':
        void queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() });
        return setBanner('requestPending');
      case 'VALIDATION_FAILED':
        return refuseFields(error, body);
      case 'MFA_REQUIRED':
        return setBanner('mfa');
      case 'RATE_LIMITED':
        return setBanner('rateLimited');
      case 'FORBIDDEN':
        return setBanner('forbidden');
      case 'NOT_FOUND':
        void queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() });
        if (!mounted.current) return;
        toast.error(tPositions('notFound'));
        return onClose();
      default:
        return setBanner('failed');
    }
  };

  const save = useMutation({
    networkMode: 'always',
    mutationFn: ({
      body,
      key,
    }: {
      body: CreateBonusChangeInput;
      key: string;
    }) =>
      apiRequest('/bonus/changes', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': key },
        schema: async () =>
          (await import('@/lib/schemas/bonus')).bonusChangeSchema,
      }),
    onSuccess: async (saved: BonusChange) => {
      if (saved.status === 'PENDING') {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() }),
          queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() }),
        ]);
        if (!mounted.current) return;
        toast.success(t('request.sent'));
        return onClose();
      }
      queryClient.setQueryData(
        bonusPositionsQuery().queryKey,
        (current) =>
          current && {
            items: current.items.map((item) =>
              item.id === saved.target.id
                ? {
                    ...item,
                    amountMinor: saved.amountMinor,
                    scheme: saved.scheme ?? item.scheme,
                  }
                : item,
            ),
          },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() });
      if (!mounted.current) return;
      toast.success(t('saved'));
      onClose();
    },
    onError: async (error, { body }) => {
      await fail(error, body);
      lock.current = false;
    },
  });
  const pending = save.isPending;
  const pendingMode = pending ? save.variables.body.mode : null;

  const send = (body: CreateBonusChangeInput) => {
    lock.current = true;
    save.mutate({ body, key: keys.keyFor(body) });
  };

  const shared = () => ({
    target: { type: 'POSITION' as const, id: base.id },
    reason,
    expected: {
      override: false as const,
      amountMinor: base.amountMinor,
      scheme: base.scheme,
    },
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lock.current || unchanged) return;
    setBanner(null);
    const problem = reasonProblem(reason);
    setErrors({
      amount: parsed === null,
      scheme: !request && scheme === null,
      reason: problem,
    });
    if (parsed === null) return amountRef.current?.focus();
    if (!request && scheme === null) return schemeRef.current?.focus();
    if (problem) return reasonRef.current?.focus();
    if (chars.focusIfInvalid()) return;
    send({
      ...shared(),
      mode: 'SET',
      amountMinor: parsed,
      ...(!request && scheme && { scheme }),
    });
  };

  const remove = () => {
    if (lock.current) return;
    setBanner(null);
    const problem = reasonProblem(reason);
    setErrors({ reason: problem });
    if (problem) return reasonRef.current?.focus();
    if (chars.focusIfInvalid()) return;
    send({ ...shared(), mode: 'REMOVE' });
  };

  const bannerText = {
    stale: t('stale'),
    unchanged: tPlaces('dialog.unchanged'),
    forbidden: tPositions('forbidden'),
    rateLimited: tPositions('rateLimited'),
    offline: tNetwork('network'),
    failed: tSaving('saveFailed'),
    requestPending: t('request.errors.pending'),
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent
        data-replaces-stage-toast=""
        size="md"
        closeLabel={tCommon('close')}
        onCloseAutoFocus={onCloseAutoFocus}
        onInteractOutside={(event) => {
          if (dirty) event.preventDefault();
        }}
      >
        <DialogTitle className="[overflow-wrap:anywhere]">
          {base.name}
        </DialogTitle>
        <DialogDescription>
          <BonusValue position={base} />
        </DialogDescription>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <AmountField
            ref={amountRef}
            value={amount}
            readOnly={pending}
            hint={t('hint')}
            invalid={errors.amount}
            onChange={(value) => {
              setAmount(value);
              setErrors((current) => ({ ...current, amount: false }));
            }}
          />
          {!request && (
            <FormField
              id="bonus-scheme"
              label={t('schemeLabel')}
              layout="group"
              required
              error={errors.scheme ? t('errors.scheme') : undefined}
            >
              {(control) => (
                <RadioGroup
                  {...control}
                  value={scheme ?? ''}
                  onValueChange={(value) => {
                    if (pending || !isScheme(value)) return;
                    setScheme(value);
                    setErrors((current) => ({ ...current, scheme: false }));
                  }}
                >
                  {BONUS_SCHEMES.map((value, index) => (
                    <RadioGroupItem
                      key={value}
                      ref={index === 0 ? schemeRef : undefined}
                      id={`bonus-scheme-${value}`}
                      value={value}
                      label={t(`scheme.${value}`)}
                    />
                  ))}
                </RadioGroup>
              )}
            </FormField>
          )}
          <ReasonField
            ref={reasonRef}
            value={reason}
            readOnly={pending}
            problem={errors.reason}
            refusal={chars.error}
            onChange={(value) => {
              setReason(value);
              setErrors((current) => ({ ...current, reason: undefined }));
            }}
          />
          {banner === 'mfa' && (
            <MfaRequiredAlert
              message={tSettings('mfaRequired')}
              next="/settings/bonuses"
            />
          )}
          {banner && banner !== 'mfa' && (
            <DialogBanner text={bannerText[banner]} />
          )}
          {unchanged && banner !== 'unchanged' && (
            <p className="text-muted-foreground text-sm">
              {tPlaces('dialog.unchanged')}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>button]:h-12 sm:[&>button]:h-10">
            {base.amountMinor !== null && (
              <Button
                type="button"
                variant="outline"
                className="sm:mr-auto"
                onClick={remove}
                aria-disabled={pending}
              >
                {pendingMode === 'REMOVE' ? tSaving('saving') : t('remove')}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={pending}
            >
              {tSaving('cancel')}
            </Button>
            <Button type="submit" disabled={unchanged} aria-disabled={pending}>
              {pendingMode === 'SET'
                ? tSaving('saving')
                : request
                  ? t('request.propose')
                  : t('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
