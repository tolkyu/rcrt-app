import type { ApiFieldError } from '@/lib/api-client';
import {
  OFFER_ADDITIONAL_TERMS_MAX,
  OFFER_ADDITIONAL_TERMS_MAX_LINES,
  OFFER_GROSS_NET,
  OFFER_PAY_PERIODS,
  OFFER_PROBATION_DAYS_MAX,
  OFFER_PROBATION_DAYS_MIN,
} from '@/lib/offer-options';
import { reasonLength } from '@/lib/reason-length';
import { hasOnlyReasonChars, normalizeReason } from '@/lib/reason-text';
import type { OfferTermsInput } from '@/lib/schemas/offer';
import type { OfferVersionView } from '@/lib/schemas/offer-read';
import { VACANCY_SALARY_CURRENCIES } from '@/lib/vacancy-options';
import { formatSalaryAmount, parseSalaryAmount } from '@/lib/vacancy-salary';

export interface OfferFormValues {
  readonly amount: string;
  readonly currency: OfferTermsInput['currency'];
  readonly grossNet: OfferTermsInput['grossNet'];
  readonly period: OfferTermsInput['period'];
  readonly startDate: string;
  readonly probationDays: string;
  readonly additionalTerms: string;
}

export const OFFER_FORM_FIELDS = [
  'amount',
  'startDate',
  'probationDays',
  'additionalTerms',
] as const;
export type OfferFormField = (typeof OFFER_FORM_FIELDS)[number];

export type OfferFormError =
  | 'amountRequired'
  | 'amountNumber'
  | 'amountTooLarge'
  | 'startDateRequired'
  | 'startDatePast'
  | 'probationRange'
  | 'tooLong'
  | 'tooManyLines'
  | 'invalidChars';

export type OfferFormErrors = Partial<Record<OfferFormField, OfferFormError>>;

export function initialOfferValues(
  terms: OfferVersionView['terms'],
  probationDays: number | undefined,
): OfferFormValues {
  return {
    amount: terms ? formatSalaryAmount(terms.amountMinor) : '',
    currency: terms?.currency ?? VACANCY_SALARY_CURRENCIES[0],
    grossNet: terms?.grossNet ?? OFFER_GROSS_NET[0],
    period: terms?.period ?? OFFER_PAY_PERIODS[0],
    startDate: terms?.startDate ?? '',
    probationDays: String(terms?.probationDays ?? probationDays ?? ''),
    additionalTerms: terms?.additionalTerms ?? '',
  };
}

export function rebaseOfferValues(
  typed: OfferFormValues,
  before: OfferFormValues,
  fresh: OfferFormValues,
): OfferFormValues {
  const pick = <K extends keyof OfferFormValues>(key: K) =>
    typed[key] === before[key] ? fresh[key] : typed[key];
  return {
    amount: pick('amount'),
    currency: pick('currency'),
    grossNet: pick('grossNet'),
    period: pick('period'),
    startDate: pick('startDate'),
    probationDays: pick('probationDays'),
    additionalTerms: pick('additionalTerms'),
  };
}

export const offerLineCount = (text: string): number => {
  const stored = normalizeReason(text);
  return stored ? stored.split('\n').length : 0;
};

export function additionalTermsError(text: string): OfferFormError | undefined {
  if (!hasOnlyReasonChars(text)) return 'invalidChars';
  if (reasonLength(text) > OFFER_ADDITIONAL_TERMS_MAX) return 'tooLong';
  return offerLineCount(text) > OFFER_ADDITIONAL_TERMS_MAX_LINES
    ? 'tooManyLines'
    : undefined;
}

function amountError(
  amount: ReturnType<typeof parseSalaryAmount>,
  text: string,
): OfferFormError | undefined {
  if (!text.trim()) return 'amountRequired';
  if (!amount.ok)
    return amount.error === 'salaryTooLarge'
      ? 'amountTooLarge'
      : 'amountNumber';
  return amount.minor === '0' ? 'amountRequired' : undefined;
}

export function readOfferForm(
  values: OfferFormValues,
  {
    today,
    probationLocked,
  }: { today: string; probationLocked: number | undefined },
):
  | { readonly ok: true; readonly terms: OfferTermsInput }
  | { readonly ok: false; readonly errors: OfferFormErrors } {
  const amount = parseSalaryAmount(values.amount);
  const probation =
    probationLocked ??
    (/^\d+$/.test(values.probationDays.trim())
      ? Number(values.probationDays)
      : NaN);
  const errors: OfferFormErrors = {};
  const refusedAmount = amountError(amount, values.amount);
  if (refusedAmount) errors.amount = refusedAmount;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.startDate))
    errors.startDate = 'startDateRequired';
  else if (values.startDate < today) errors.startDate = 'startDatePast';
  if (
    probationLocked === undefined &&
    !(
      probation >= OFFER_PROBATION_DAYS_MIN &&
      probation <= OFFER_PROBATION_DAYS_MAX
    )
  )
    errors.probationDays = 'probationRange';
  const refusedText = additionalTermsError(values.additionalTerms);
  if (refusedText) errors.additionalTerms = refusedText;
  if (!amount.ok || Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    terms: {
      amountMinor: amount.minor,
      currency: values.currency,
      grossNet: values.grossNet,
      period: values.period,
      startDate: values.startDate,
      probationDays: probation,
      additionalTerms: normalizeReason(values.additionalTerms) || null,
    },
  };
}

const SERVER_FIELDS: Readonly<Record<string, OfferFormField>> = {
  'body.terms.amountMinor': 'amount',
  'body.terms.startDate': 'startDate',
  'body.terms.probationDays': 'probationDays',
  'body.terms.additionalTerms': 'additionalTerms',
};

const FIELD_FALLBACK: Readonly<Record<OfferFormField, OfferFormError>> = {
  amount: 'amountRequired',
  startDate: 'startDateRequired',
  probationDays: 'probationRange',
  additionalTerms: 'invalidChars',
};

const SERVER_CODES: Readonly<Record<string, OfferFormError>> = {
  date_in_past: 'startDatePast',
  too_many_lines: 'tooManyLines',
  too_big: 'tooLong',
};

export function refusedOfferFields(
  fieldErrors: readonly ApiFieldError[],
): OfferFormErrors {
  const errors: OfferFormErrors = {};
  for (const { path, code } of fieldErrors) {
    const field = SERVER_FIELDS[path];
    if (field) errors[field] = SERVER_CODES[code] ?? FIELD_FALLBACK[field];
  }
  return errors;
}
