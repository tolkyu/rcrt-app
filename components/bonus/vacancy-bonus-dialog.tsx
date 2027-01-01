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
import { vacancyBonusQuery } from '@/lib/queries/bonus';
import { queryKeys } from '@/lib/query-keys';
import { refusedTexts } from '@/lib/reason-refusals';
import type { CreateBonusChangeInput, VacancyBonus } from '@/lib/schemas/bonus';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { toast } from '@/lib/toast';
import { isoDay } from './bonus-day';
import {
  AmountField,
  DialogBanner,
  ReasonField,
  reasonProblem,
  type ReasonProblem,
} from './bonus-dialog-parts';

const CHOICES = ['INHERIT', 'SET', 'REMOVE'] as const;
type Choice = (typeof CHOICES)[number];
type Stored = NonNullable<VacancyBonus['editing']>;
type Banner =
  | { readonly kind: 'tooSoon'; readonly day: string }
  | {
      readonly kind:
        | 'stale'
        | 'unchanged'
        | 'closed'
        | 'requestPending'
        | 'schemeMissing'
        | 'forbidden'
        | 'rateLimited'
        | 'offline'
        | 'failed';
    }
  | { readonly kind: 'mfa' };
interface Errors {
  readonly amount?: boolean;
  readonly reason?: ReasonProblem;
}

const isChoice = (value: string): value is Choice =>
  CHOICES.some((choice) => choice === value);

const fieldsOf = ({ override, amountMinor }: Stored) => ({
  choice: (!override
    ? 'INHERIT'
    : amountMinor === null
      ? 'REMOVE'
      : 'SET') satisfies Choice as Choice,
  amount: amountMinor === null ? '' : bonusDollars(amountMinor).toString(),
});

export function VacancyBonusDialog({
  vacancy,
  bonus,
  request,
  onClose,
  onCloseAutoFocus,
}: {
  vacancy: Pick<VacancyDetail, 'id' | 'title' | 'position'>;
  bonus: VacancyBonus;
  request: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('bonus');
  const tCommon = useTranslations('common');
  const tSaving = useTranslations('settings.common');
  const tPlaces = useTranslations('settings.polygraphPlaces');
  const tPositions = useTranslations('positions.errors');
  const tNetwork = useTranslations('vacancies.draft.close.error');
  const tVacancy = useTranslations('vacancies');
  const tRouting = useTranslations('applications.routing');
  const queryClient = useQueryClient();
  const options = vacancyBonusQuery(vacancy.id, vacancy.position?.id ?? null);
  const [base, setBase] = useState(() => bonus.editing!);
  const [choice, setChoice] = useState(() => fieldsOf(base).choice);
  const [amount, setAmount] = useState(() => fieldsOf(base).amount);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [refused, setRefused] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [keys] = useState(() => createAttemptKeys());
  const [reasonRef, chars] = useReasonChars(reason, refused);
  const amountRef = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const schemeMissing = base.positionScheme === null;
  const parsed = parseBonusDollars(amount);
  const initial = fieldsOf(base);
  const unchanged =
    choice === initial.choice &&
    (choice !== 'SET' || parsed === base.amountMinor);
  const dirty =
    choice !== initial.choice || amount !== initial.amount || reason !== '';

  const adoptStored = async () => {
    try {
      await queryClient.refetchQueries(
        { queryKey: options.queryKey },
        { throwOnError: true },
      );
    } catch {
      return false;
    }
    const fresh = queryClient.getQueryData(options.queryKey)?.editing;
    if (!fresh || !mounted.current) return false;
    const next = fieldsOf(fresh);
    setChoice((current) =>
      current === initial.choice ? next.choice : current,
    );
    setAmount((current) =>
      current === initial.amount ? next.amount : current,
    );
    setBase(fresh);
    return true;
  };

  const refuseFields = (error: ApiError, body: CreateBonusChangeInput) => {
    const paths = new Set(error.fieldErrors.map((field) => field.path));
    const text = refusedTexts(error, body).reason;
    if (text !== undefined) setRefused(text);
    const invalidAmount = paths.has('body.amountMinor');
    setErrors({ amount: invalidAmount });
    if (invalidAmount) amountRef.current?.focus();
    else if (text === undefined) setBanner({ kind: 'failed' });
  };

  const fail = async (error: unknown, body: CreateBonusChangeInput) => {
    if (!(error instanceof ApiError)) return setBanner({ kind: 'offline' });
    switch (error.code) {
      case 'STALE_STATE':
        return setBanner({
          kind: (await adoptStored()) ? 'stale' : 'failed',
        });
      case 'NOTHING_CHANGED':
        await adoptStored();
        return setBanner({ kind: 'unchanged' });
      case 'BONUS_CHANGE_TOO_SOON': {
        await adoptStored();
        const day = error.details.nextChangeOn;
        return setBanner(day ? { kind: 'tooSoon', day } : { kind: 'failed' });
      }
      case 'POSITION_SCHEME_MISSING':
        await adoptStored();
        return setBanner({ kind: 'schemeMissing' });
      case 'VACANCY_NOT_OPEN':
        void queryClient.invalidateQueries({
          queryKey: queryKeys.vacancy(vacancy.id),
        });
        return setBanner({ kind: 'closed' });
      case 'BONUS_REQUEST_PENDING':
        void queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() });
        return setBanner({ kind: 'requestPending' });
      case 'VALIDATION_FAILED':
        return refuseFields(error, body);
      case 'MFA_REQUIRED':
        return setBanner({ kind: 'mfa' });
      case 'RATE_LIMITED':
        return setBanner({ kind: 'rateLimited' });
      case 'FORBIDDEN':
        return setBanner({ kind: 'forbidden' });
      case 'NOT_FOUND':
        void queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.vacancy(vacancy.id),
        });
        if (!mounted.current) return;
        toast.error(tVacancy('detail.notFoundTitle'));
        return onClose();
      default:
        return setBanner({ kind: 'failed' });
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
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.bonusAll() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.vacancy(vacancy.id),
        }),
      ]);
      if (!mounted.current) return;
      toast.success(
        saved.status === 'PENDING' ? t('request.sent') : t('saved'),
      );
      onClose();
    },
    onError: async (error, { body }) => {
      await fail(error, body);
      lock.current = false;
    },
  });
  const pending = save.isPending;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lock.current || unchanged) return;
    setBanner(null);
    const problem = reasonProblem(reason);
    const invalidAmount = choice === 'SET' && parsed === null;
    setErrors({ amount: invalidAmount, reason: problem });
    if (invalidAmount) return amountRef.current?.focus();
    if (problem) return reasonRef.current?.focus();
    if (chars.focusIfInvalid()) return;
    const shared = {
      target: { type: 'VACANCY' as const, id: vacancy.id },
      reason,
      expected: {
        override: base.override,
        amountMinor: base.amountMinor,
        scheme: null,
      },
    };
    const body: CreateBonusChangeInput =
      choice === 'SET'
        ? { ...shared, mode: choice, amountMinor: parsed! }
        : { ...shared, mode: choice };
    lock.current = true;
    save.mutate({ body, key: keys.keyFor(body) });
  };

  const label = {
    INHERIT: t('vacancy.asPosition'),
    SET: t('vacancy.own'),
    REMOVE: t('none'),
  } satisfies Record<Choice, string>;
  const bannerText = (shown: Exclude<Banner, { kind: 'mfa' }>) => {
    if (shown.kind === 'tooSoon')
      return t('limit', { date: isoDay(shown.day) });
    return {
      stale: t('stale'),
      unchanged: tPlaces('dialog.unchanged'),
      closed: tRouting('vacancyClosed'),
      requestPending: t('request.errors.pending'),
      schemeMissing: t('errors.schemeMissing'),
      forbidden: tPositions('forbidden'),
      rateLimited: tPositions('rateLimited'),
      offline: tNetwork('network'),
      failed: tSaving('saveFailed'),
    }[shown.kind];
  };
  const submitLabel = request
    ? t('request.propose')
    : {
        INHERIT: tVacancy('priorityOverride.save'),
        SET: t('save'),
        REMOVE: t('remove'),
      }[choice];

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
        <DialogTitle>{t('vacancy.title')}</DialogTitle>
        <DialogDescription className="[overflow-wrap:anywhere]">
          {vacancy.title}
        </DialogDescription>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField
            id="bonus-choice"
            label={t('vacancy.title')}
            layout="group"
            hint={schemeMissing ? t('errors.schemeMissing') : undefined}
          >
            {(control) => (
              <RadioGroup
                {...control}
                value={choice}
                onValueChange={(value) => {
                  if (pending || !isChoice(value)) return;
                  setChoice(value);
                  setErrors((current) => ({ ...current, amount: false }));
                }}
              >
                {CHOICES.map((value) => (
                  <RadioGroupItem
                    key={value}
                    id={`bonus-choice-${value}`}
                    value={value}
                    label={label[value]}
                    disabled={schemeMissing && value !== 'INHERIT'}
                  />
                ))}
              </RadioGroup>
            )}
          </FormField>
          {choice === 'SET' && (
            <AmountField
              ref={amountRef}
              value={amount}
              readOnly={pending}
              invalid={errors.amount}
              onChange={(value) => {
                setAmount(value);
                setErrors((current) => ({ ...current, amount: false }));
              }}
            />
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
          <p className="text-muted-foreground text-sm">{t('hint')}</p>
          {!request && (
            <p className="text-muted-foreground text-sm">
              {t('limit', { date: isoDay(base.nextChangeIfSaved) })}
            </p>
          )}
          {banner?.kind === 'mfa' && (
            <MfaRequiredAlert
              message={tVacancy('deleteDialog.error.mfaRequired')}
              next={`/vacancies/${vacancy.id}`}
            />
          )}
          {banner && banner.kind !== 'mfa' && (
            <DialogBanner text={bannerText(banner)} />
          )}
          {unchanged && banner?.kind !== 'unchanged' && (
            <p className="text-muted-foreground text-sm">
              {tPlaces('dialog.unchanged')}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end [&>button]:h-12 sm:[&>button]:h-10">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={pending}
            >
              {tSaving('cancel')}
            </Button>
            <Button type="submit" disabled={unchanged} aria-disabled={pending}>
              {pending ? tSaving('saving') : submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
