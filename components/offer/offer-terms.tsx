'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { formatVacancyMoney } from '@/components/vacancies/money';
import { DATE_ONLY } from '@/lib/format';
import type { OfferVersionView } from '@/lib/schemas/offer-read';
import {
  OFFER_DECLINE_REASON_CODES,
  type OfferDeclineReason,
} from '@/server/domain/offer/rules';

const isDeclineReason = (code: string): code is OfferDeclineReason =>
  (OFFER_DECLINE_REASON_CODES as readonly string[]).includes(code);

export function Row({
  label,
  wide,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
      <dt className="text-muted-foreground text-xs font-medium">{label}</dt>
      <dd className="text-foreground [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function useOfferDate() {
  const format = useFormatter();
  return (date: string) =>
    format.dateTime(new Date(`${date}T12:00:00Z`), DATE_ONLY);
}

export function OfferTerms({ version }: { version: OfferVersionView }) {
  const t = useTranslations('applications.offer');
  const day = useOfferDate();
  const { terms, letter, confirmedStartDate, decline } = version;
  if (!terms && !letter && !decline) return null;
  return (
    <dl className="grid gap-2 sm:grid-cols-2">
      {terms && (
        <>
          <Row label={t('fields.amount')}>
            <span className="font-semibold tabular-nums">
              {formatVacancyMoney(terms.amountMinor, terms.currency)}
            </span>
            <span className="block">{t(`grossNet.${terms.grossNet}`)}</span>
            <span className="block">{t(`period.${terms.period}`)}</span>
          </Row>
          <Row label={t('fields.startDate')}>{day(terms.startDate)}</Row>
          <Row label={t('fields.probationDays')}>{terms.probationDays}</Row>
        </>
      )}
      {letter && (
        <Row label={t('fields.letterDate')}>
          {day(letter.letterDate)}
          <span className="block font-medium">
            {t('validThrough', { date: day(letter.validThrough) })}
          </span>
        </Row>
      )}
      {confirmedStartDate && (
        <Row label={t('fields.confirmedStartDate')}>
          {day(confirmedStartDate)}
        </Row>
      )}
      {decline && isDeclineReason(decline.reasonCode) && (
        <Row label={t('fields.declineReason')}>
          {t(`declineReasons.${decline.reasonCode}`)}
        </Row>
      )}
      {decline?.comment && (
        <Row wide label={t('fields.comment')}>
          <span className="whitespace-pre-line">{decline.comment}</span>
        </Row>
      )}
      {terms?.additionalTerms && (
        <Row wide label={t('fields.additionalTerms')}>
          <span className="whitespace-pre-line">{terms.additionalTerms}</span>
        </Row>
      )}
    </dl>
  );
}
