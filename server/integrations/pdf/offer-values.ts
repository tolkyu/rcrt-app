import 'server-only';
import { createTranslator } from 'use-intl/core';
import type { OfferTemplateValues } from '@/lib/offer-template';
import { formatSalaryAmount } from '@/lib/vacancy-salary';
import messages from '@/messages/uk.json';

const t = createTranslator({
  locale: 'uk',
  messages,
  namespace: 'offerLetter',
  timeZone: 'Europe/Kyiv',
});

const longDate = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export const offerDraftWatermark = messages.vacancies.status.DRAFT;

export interface OfferLetterData {
  readonly candidateName: string;
  readonly position: string;
  readonly vertical: string;
  readonly amountMinor: string;
  readonly currency: 'UAH' | 'USD' | 'EUR';
  readonly grossNet: 'GROSS' | 'NET';
  readonly period: 'MONTH' | 'YEAR';
  readonly startDate: string;
  readonly probationDays: number;
  readonly additionalTerms?: string | null;
  readonly letterDate?: string | null;
  readonly validThrough?: string | null;
  readonly signerName: string;
  readonly companyName: string;
}

const date = (value: string | null | undefined) =>
  value ? longDate.format(new Date(`${value}T00:00:00Z`)) : '';

const money = (minor: string) =>
  formatSalaryAmount(minor).replace(/,(\d)$/, ',$10');

export function offerLetterValues(data: OfferLetterData): OfferTemplateValues {
  return {
    candidateName: data.candidateName,
    position: data.position,
    vertical: data.vertical,
    salary: money(data.amountMinor),
    currency: data.currency,
    grossNet: t(`grossNet.${data.grossNet}`),
    payPeriod: t(`period.${data.period}`),
    startDate: date(data.startDate),
    probation: t('probationDays', { days: data.probationDays }),
    additionalTerms: data.additionalTerms?.replace(/\r\n?/g, '\n') ?? '',
    letterDate: date(data.letterDate),
    validThrough: date(data.validThrough),
    signerName: data.signerName,
    companyName: data.companyName,
  };
}
