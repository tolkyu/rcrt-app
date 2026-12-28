'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api-client';
import type { PipelineFailure } from '@/lib/application-pipeline';
import { kyivDate } from '@/lib/kyiv-date';
import {
  OFFER_ADDITIONAL_TERMS_MAX,
  OFFER_ADDITIONAL_TERMS_MAX_LINES,
  OFFER_GROSS_NET,
  OFFER_PAY_PERIODS,
} from '@/lib/offer-options';
import { vacancyDetailQuery } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';
import { reasonLength } from '@/lib/reason-length';
import type { OfferView } from '@/lib/schemas/offer-read';
import { VACANCY_SALARY_CURRENCIES } from '@/lib/vacancy-options';
import { normalizeSalaryText, parseSalaryAmount } from '@/lib/vacancy-salary';
import { salaryOutsideRange } from '@/server/domain/offer/salary';
import type { OfferAccess, OfferDialogMode } from './candidate-offer';
import {
  additionalTermsError,
  initialOfferValues,
  OFFER_FORM_FIELDS,
  offerLineCount,
  readOfferForm,
  rebaseOfferValues,
  refusedOfferFields,
  type OfferFormError,
  type OfferFormErrors,
  type OfferFormField,
  type OfferFormValues,
} from './offer-form';
import { useOfferWrite } from './use-offer-write';

interface KeptDraft {
  readonly base: string;
  readonly values: OfferFormValues;
}

const baseOf = (mode: OfferDialogMode, view: OfferView) =>
  initialOfferValues(
    mode === 'CREATE' ? undefined : view.versions[0]?.terms,
    view.defaults?.probationDays,
  );

export default function OfferDraftDialog({
  mode,
  opened,
  live,
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  canSetProbation,
  access,
  refresh,
  onClose,
  onSaved,
  onCloseAutoFocus,
}: {
  mode: OfferDialogMode;
  opened: OfferView;
  live: OfferView;
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  canSetProbation: boolean;
  access: OfferAccess;
  refresh: () => Promise<OfferView | undefined>;
  onClose: () => void;
  onSaved: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('applications.offer');
  const common = useTranslations('common');
  const salaryText = useTranslations('vacancyForm.errors');
  const content = useTranslations('vacancies.contentEdit');
  const submitText = useTranslations('candidates.edit');
  const client = useQueryClient();
  const id = useId();
  const draftKey = queryKeys.offerDraft(candidateId, applicationId, mode);
  const [target, setTarget] = useState(opened);
  const [initial] = useState(() => baseOf(mode, opened));
  const [values, setValues] = useState(() => {
    const kept = client.getQueryData<KeptDraft>(draftKey);
    return kept?.base === JSON.stringify(initial) ? kept.values : initial;
  });
  const [errors, setErrors] = useState<OfferFormErrors>({});
  const [failure, setFailure] = useState<PipelineFailure | 'unchanged' | null>(
    null,
  );
  const amountRef = useRef<HTMLInputElement>(null);
  const startRef = useRef<HTMLInputElement>(null);
  const probationRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLTextAreaElement>(null);
  const probationLocked = canSetProbation
    ? undefined
    : Number(baseOf(mode, target).probationDays);
  const vacancy = useQuery(vacancyDetailQuery(vacancyId));

  const keep = (base: OfferFormValues, next: OfferFormValues) => {
    client.setQueryDefaults(draftKey, { gcTime: Infinity });
    client.setQueryData<KeptDraft>(draftKey, {
      base: JSON.stringify(base),
      values: next,
    });
  };
  const change = <K extends keyof OfferFormValues>(
    key: K,
    value: OfferFormValues[K],
  ) => {
    const next = { ...values, [key]: value };
    setValues(next);
    keep(baseOf(mode, target), next);
    setErrors((shown) => {
      const rest = { ...shown };
      delete rest[key as OfferFormField];
      return rest;
    });
    if (failure === 'unchanged') setFailure(null);
  };
  const show = (refused: OfferFormErrors) => {
    setErrors(refused);
    const first = OFFER_FORM_FIELDS.find((field) => refused[field]);
    if (first)
      ({
        amount: amountRef,
        startDate: startRef,
        probationDays: probationRef,
        additionalTerms: termsRef,
      })[first].current?.focus();
    return Boolean(first);
  };
  const write = useOfferWrite({
    candidateId,
    applicationId,
    vacancyId,
    access,
    onStored: () => client.removeQueries({ queryKey: draftKey }),
    onSaved,
    onRefused: (next, error) => {
      const issues = error instanceof ApiError ? error.fieldErrors : [];
      if (show(refusedOfferFields(issues))) return;
      if (issues.some(({ code }) => code === 'nothing_changed'))
        return setFailure('unchanged');
      setFailure(next);
      if (next === 'stale')
        refresh()
          .then((view) => {
            if (!view) return;
            const fresh = baseOf(mode, view);
            const merged = rebaseOfferValues(
              values,
              baseOf(mode, target),
              fresh,
            );
            setTarget(view);
            setValues(merged);
            keep(fresh, merged);
          })
          .catch(() => undefined);
    },
  });
  const save = () => {
    const read = readOfferForm(values, {
      today: kyivDate(new Date()),
      probationLocked,
    });
    if (!read.ok) return void show(read.errors);
    const expectedVersion = target.applicationVersion;
    const offerId = target.versions[0]?.id;
    setFailure(null);
    setErrors({});
    void write.submit(
      mode === 'EDIT' && offerId
        ? {
            method: 'PATCH',
            body: { expectedVersion, offerId, terms: read.terms },
          }
        : { method: 'POST', body: { expectedVersion, terms: read.terms } },
    );
  };

  const amount = parseSalaryAmount(values.amount);
  const range = vacancy.data;
  const outside = Boolean(
    range &&
    amount.ok &&
    amount.minor !== '0' &&
    salaryOutsideRange(
      {
        amountMinor: BigInt(amount.minor),
        currency: values.currency,
        period: values.period,
      },
      {
        minMinor: range.salaryMinMinor ? BigInt(range.salaryMinMinor) : null,
        maxMinor: range.salaryMaxMinor ? BigInt(range.salaryMaxMinor) : null,
        currency: range.salaryCurrency,
      },
    ),
  );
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
  const unavailable = !live.actions.includes(mode);
  const shown = failure ?? (unavailable ? 'stale' : null);
  return (
    <PipelineFormDialog
      title={t(`actions.${mode}`)}
      description={candidateName}
      consequence={[]}
      confirmLabel={submitText('submit')}
      pending={write.pending}
      initialFocus={amountRef}
      error={
        shown === 'unchanged' ? (
          content('saveNoChanges')
        ) : shown ? (
          <PipelineError failure={shown} />
        ) : null
      }
      confirmBlocked={unavailable || !access.enabled()}
      blockedReason={null}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={save}
    >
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
            readOnly={write.pending}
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
            disabled={write.pending}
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
            disabled={write.pending}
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
            disabled={write.pending}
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
            readOnly={write.pending}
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
            readOnly={!canSetProbation || write.pending}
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
            readOnly={write.pending}
            onChange={(event) => change('additionalTerms', event.target.value)}
          />
        )}
      </FormField>
    </PipelineFormDialog>
  );
}
