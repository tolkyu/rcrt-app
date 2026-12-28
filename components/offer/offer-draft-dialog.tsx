'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api-client';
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
import type { OfferDialogMode } from './candidate-offer';
import { OfferCommentField, useOfferComment } from './offer-comment-field';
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
import { useOfferDialog, type OfferDialogProps } from './use-offer-dialog';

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
  canSetProbation,
  ...props
}: OfferDialogProps & { mode: OfferDialogMode; canSetProbation: boolean }) {
  const { opened, candidateId, applicationId, vacancyId } = props;
  const t = useTranslations('applications.offer');
  const common = useTranslations('common');
  const salaryText = useTranslations('vacancyForm.errors');
  const content = useTranslations('vacancies.contentEdit');
  const submitText = useTranslations('candidates.edit');
  const client = useQueryClient();
  const id = useId();
  const draftKey = queryKeys.offerDraft(candidateId, applicationId, mode);
  const [initial] = useState(() => baseOf(mode, opened));
  const [values, setValues] = useState(() => {
    const kept = client.getQueryData<KeptDraft>(draftKey);
    return kept?.base === JSON.stringify(initial) ? kept.values : initial;
  });
  const [errors, setErrors] = useState<OfferFormErrors>({});
  const [unchanged, setUnchanged] = useState(false);
  const comment = useOfferComment();
  const replacesAccepted = mode === 'REPLACE_ACCEPTED';
  const amountRef = useRef<HTMLInputElement>(null);
  const startRef = useRef<HTMLInputElement>(null);
  const probationRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLTextAreaElement>(null);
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
    setUnchanged(false);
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
  const dialog = useOfferDialog(props, mode, {
    cancels: mode === 'REPLACE_SENT' || mode === 'REPLACE_ACCEPTED',
    onStored: () => client.removeQueries({ queryKey: draftKey }),
    onFieldErrors: (error) => {
      const issues = error instanceof ApiError ? error.fieldErrors : [];
      if (issues.some(({ path }) => path === 'body.comment')) {
        comment.require();
        return true;
      }
      if (show(refusedOfferFields(issues))) return true;
      if (!issues.some(({ code }) => code === 'nothing_changed')) return false;
      setUnchanged(true);
      return true;
    },
    onRebase: (view) => {
      const fresh = baseOf(mode, view);
      const merged = rebaseOfferValues(values, baseOf(mode, target), fresh);
      setValues(merged);
      keep(fresh, merged);
    },
  });
  const { target } = dialog;
  const probationLocked = canSetProbation
    ? undefined
    : Number(baseOf(mode, target).probationDays);
  const save = () => {
    const read = readOfferForm(values, {
      today: kyivDate(new Date()),
      probationLocked,
    });
    if (!read.ok) return void show(read.errors);
    const text = comment.value.trim();
    if (replacesAccepted) {
      if (comment.focusIfInvalid()) return;
      if (!text) return comment.require();
    }
    const expectedVersion = target.applicationVersion;
    const offerId = target.versions[0]?.id;
    setUnchanged(false);
    setErrors({});
    dialog.submit(
      mode === 'EDIT' && offerId
        ? {
            path: 'draft',
            body: { expectedVersion, offerId, terms: read.terms },
          }
        : {
            path: 'versions',
            body: {
              expectedVersion,
              terms: read.terms,
              ...(replacesAccepted ? { comment: text } : {}),
            },
          },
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
  return (
    <PipelineFormDialog
      title={t(`actions.${mode}`)}
      description={props.candidateName}
      consequence={
        mode === 'REPLACE_SENT'
          ? [t('notes.replaceSent')]
          : replacesAccepted
            ? [t('notes.replaceAccepted')]
            : []
      }
      confirmLabel={submitText('submit')}
      pending={dialog.pending}
      initialFocus={amountRef}
      error={unchanged ? content('saveNoChanges') : dialog.error}
      confirmBlocked={dialog.blocked}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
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
            readOnly={dialog.pending}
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
            disabled={dialog.pending}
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
            disabled={dialog.pending}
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
            disabled={dialog.pending}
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
            readOnly={dialog.pending}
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
            readOnly={!canSetProbation || dialog.pending}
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
            readOnly={dialog.pending}
            onChange={(event) => change('additionalTerms', event.target.value)}
          />
        )}
      </FormField>
      {replacesAccepted && (
        <OfferCommentField
          id={`${id}-comment`}
          comment={comment}
          required
          readOnly={dialog.pending}
        />
      )}
    </PipelineFormDialog>
  );
}
