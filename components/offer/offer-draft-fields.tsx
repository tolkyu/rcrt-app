'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { RefObject } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Textarea } from '@/components/ui/textarea';
import { kyivDate } from '@/lib/kyiv-date';
import {
  OFFER_ADDITIONAL_TERMS_MAX,
  OFFER_ADDITIONAL_TERMS_MAX_LINES,
  OFFER_GROSS_NET,
  OFFER_PAY_PERIODS,
} from '@/lib/offer-options';
import { reasonLength } from '@/lib/reason-length';
import { VACANCY_SALARY_CURRENCIES } from '@/lib/vacancy-options';
import { normalizeSalaryText } from '@/lib/vacancy-salary';
import {
  additionalTermsError,
  offerLineCount,
  type OfferFormError,
  type OfferFormErrors,
  type OfferFormValues,
} from './offer-form';

export function OfferDraftFields({
  id,
  values,
  errors,
  change,
  pending,
  outside,
  canSetProbation,
  probationLocked,
  amountRef,
  startRef,
  probationRef,
  termsRef,
}: {
  id: string;
  values: OfferFormValues;
  errors: OfferFormErrors;
  change: <K extends keyof OfferFormValues>(
    key: K,
    value: OfferFormValues[K],
  ) => void;
  pending: boolean;
  outside: boolean;
  canSetProbation: boolean;
  probationLocked: number | undefined;
  amountRef: RefObject<HTMLInputElement | null>;
  startRef: RefObject<HTMLInputElement | null>;
  probationRef: RefObject<HTMLInputElement | null>;
  termsRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useTranslations('applications.offer');
  const common = useTranslations('common');
  const salaryText = useTranslations('vacancyForm.errors');
  const message = (code: OfferFormError | undefined) => {
    if (!code) return undefined;
    switch (code) {
      case 'amountNumber':
        return salaryText('salaryNumber');
      case 'amountTooLarge':
        return salaryText('salaryTooLarge');
      case 'tooLong':
        return salaryText('locationLong', { max: OFFER_ADDITIONAL_TERMS_MAX });
      case 'tooManyLines':
        return t('proposed.tooManyLines', {
          max: OFFER_ADDITIONAL_TERMS_MAX_LINES,
        });
      case 'invalidChars':
        return common('invalidChars');
      default:
        return t(`errors.${code}`);
    }
  };
  const textError =
    additionalTermsError(values.additionalTerms) ?? errors.additionalTerms;
  return (
    <>
      <FormField
        id={`${id}-amount`}
        label={t('fields.amount')}
        required
        error={message(errors.amount)}
      >
        {(control) => (
          <Input
            {...control}
            ref={amountRef}
            inputMode="decimal"
            autoComplete="off"
            value={values.amount}
            readOnly={pending}
            onChange={(event) => change('amount', event.target.value)}
            onBlur={() => {
              const next = normalizeSalaryText(values.amount);
              if (next !== values.amount) change('amount', next);
            }}
          />
        )}
      </FormField>
      <div role="status" className="empty:-mt-4">
        {outside && (
          <p className="bg-warning-subtle text-warning-text flex items-start gap-2 rounded-lg p-3 text-sm">
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            {t('warnings.SALARY_OUTSIDE_RANGE')}
          </p>
        )}
      </div>
      <FormField
        id={`${id}-currency`}
        label={t('fields.currency')}
        layout="group"
      >
        {(control) => (
          <SegmentedControl
            {...control}
            className="self-start"
            disabled={pending}
            value={values.currency}
            options={VACANCY_SALARY_CURRENCIES.map((value) => ({
              value,
              label: value,
            }))}
            onValueChange={(value) => {
              const next = VACANCY_SALARY_CURRENCIES.find(
                (item) => item === value,
              );
              if (next) change('currency', next);
            }}
          />
        )}
      </FormField>
      <FormField
        id={`${id}-gross`}
        label={t('proposed.grossNetLabel')}
        layout="group"
      >
        {(control) => (
          <RadioGroup
            {...control}
            disabled={pending}
            value={values.grossNet}
            onValueChange={(value) => {
              const next = OFFER_GROSS_NET.find((item) => item === value);
              if (next) change('grossNet', next);
            }}
          >
            {OFFER_GROSS_NET.map((item) => (
              <RadioGroupItem
                key={item}
                id={`${id}-${item}`}
                value={item}
                label={t(`grossNet.${item}`)}
              />
            ))}
          </RadioGroup>
        )}
      </FormField>
      <FormField
        id={`${id}-period`}
        label={t('proposed.periodLabel')}
        layout="group"
      >
        {(control) => (
          <SegmentedControl
            {...control}
            className="self-start"
            disabled={pending}
            value={values.period}
            options={OFFER_PAY_PERIODS.map((value) => ({
              value,
              label: t(`period.${value}`),
            }))}
            onValueChange={(value) => {
              const next = OFFER_PAY_PERIODS.find((item) => item === value);
              if (next) change('period', next);
            }}
          />
        )}
      </FormField>
      <FormField
        id={`${id}-start`}
        label={t('fields.startDate')}
        required
        error={message(errors.startDate)}
      >
        {(control) => (
          <Input
            {...control}
            ref={startRef}
            type="date"
            min={kyivDate(new Date())}
            max="2100-12-31"
            value={values.startDate}
            readOnly={pending}
            onChange={(event) => change('startDate', event.target.value)}
          />
        )}
      </FormField>
      <FormField
        id={`${id}-probation`}
        label={t('fields.probationDays')}
        required={canSetProbation}
        error={message(errors.probationDays)}
      >
        {(control) => (
          <Input
            {...control}
            ref={probationRef}
            inputMode="numeric"
            value={
              canSetProbation ? values.probationDays : String(probationLocked)
            }
            readOnly={!canSetProbation || pending}
            className={canSetProbation ? undefined : 'bg-surface-muted'}
            onChange={(event) => change('probationDays', event.target.value)}
          />
        )}
      </FormField>
      <FormField
        id={`${id}-terms`}
        label={t('fields.additionalTerms')}
        error={message(textError)}
        hint={t('proposed.lines', {
          count: offerLineCount(values.additionalTerms),
          max: OFFER_ADDITIONAL_TERMS_MAX_LINES,
        })}
        counter={{
          count: reasonLength(values.additionalTerms),
          max: OFFER_ADDITIONAL_TERMS_MAX,
        }}
      >
        {(control) => (
          <Textarea
            {...control}
            ref={termsRef}
            value={values.additionalTerms}
            readOnly={pending}
            onChange={(event) => change('additionalTerms', event.target.value)}
          />
        )}
      </FormField>
    </>
  );
}
