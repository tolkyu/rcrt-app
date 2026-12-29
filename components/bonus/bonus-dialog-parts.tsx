'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Ref } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { BONUS_REASON_MAX } from '@/lib/bonus-options';
import { reasonLength } from '@/lib/reason-length';

export type ReasonProblem = 'required' | 'tooLong';

export const reasonProblem = (reason: string): ReasonProblem | undefined => {
  const length = reasonLength(reason);
  if (length === 0) return 'required';
  return length > BONUS_REASON_MAX ? 'tooLong' : undefined;
};

export function AmountField({
  ref,
  value,
  readOnly,
  hint,
  invalid,
  onChange,
}: {
  ref: Ref<HTMLInputElement>;
  value: string;
  readOnly: boolean;
  hint?: string;
  invalid: boolean | undefined;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('bonus');
  return (
    <FormField
      id="bonus-amount"
      label={t('amountLabel')}
      required
      hint={hint}
      error={invalid ? t('errors.amount') : undefined}
    >
      {(control) => (
        <Input
          {...control}
          ref={ref}
          inputMode="numeric"
          autoComplete="off"
          value={value}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FormField>
  );
}

export function ReasonField({
  ref,
  value,
  readOnly,
  problem,
  refusal,
  onChange,
}: {
  ref: Ref<HTMLTextAreaElement>;
  value: string;
  readOnly: boolean;
  problem: ReasonProblem | undefined;
  refusal: string | undefined;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('bonus');
  const tCommon = useTranslations('common');
  const error =
    problem === 'required'
      ? tCommon('confirmReasonRequired')
      : problem === 'tooLong'
        ? tCommon('confirmReasonTooLong', { max: BONUS_REASON_MAX })
        : refusal;
  return (
    <FormField
      id="bonus-reason"
      label={t('reasonLabel')}
      required
      error={error}
      counter={{ count: reasonLength(value), max: BONUS_REASON_MAX }}
    >
      {(control) => (
        <Textarea
          {...control}
          ref={ref}
          value={value}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FormField>
  );
}

export function DialogBanner({ text }: { text: string }) {
  return (
    <div
      role="alert"
      className="bg-warning-subtle text-warning-text flex items-start gap-2 rounded-lg p-3 text-sm"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {text}
    </div>
  );
}
