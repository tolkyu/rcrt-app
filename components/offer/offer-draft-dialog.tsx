'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { ApiError } from '@/lib/api-client';
import { kyivDate } from '@/lib/kyiv-date';
import { vacancyDetailQuery } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';
import type { OfferView } from '@/lib/schemas/offer-read';
import { parseSalaryAmount } from '@/lib/vacancy-salary';
import { salaryOutsideRange } from '@/server/domain/offer/salary';
import type { OfferDialogMode } from './candidate-offer';
import { OfferCommentField, useOfferComment } from './offer-comment-field';
import {
  initialOfferValues,
  OFFER_FORM_FIELDS,
  readOfferForm,
  rebaseOfferValues,
  refusedOfferFields,
  type OfferFormErrors,
  type OfferFormField,
  type OfferFormValues,
} from './offer-form';
import { OfferDraftFields } from './offer-draft-fields';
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
      <OfferDraftFields
        id={id}
        values={values}
        errors={errors}
        change={change}
        pending={dialog.pending}
        outside={outside}
        canSetProbation={canSetProbation}
        probationLocked={probationLocked}
        amountRef={amountRef}
        startRef={startRef}
        probationRef={probationRef}
        termsRef={termsRef}
      />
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
