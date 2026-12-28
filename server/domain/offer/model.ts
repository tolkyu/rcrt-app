import type { Stage, VacancyStatus } from '../../authz/types';
import type { KyivDate } from '../pipeline/working-days';

export type OfferStatus =
  'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'SUPERSEDED';

export type SupersededCause = 'NEW_VERSION' | 'CLOSED' | 'MOVED_BACK';

export type SalaryCurrency = 'UAH' | 'USD' | 'EUR';

export interface OfferTerms {
  readonly amountMinor: bigint;
  readonly currency: SalaryCurrency;
  readonly grossNet: 'GROSS' | 'NET';
  readonly period: 'MONTH' | 'YEAR';
  readonly startDate: KyivDate;
  readonly probationDays: number;
  readonly additionalTerms: string | null;
}

export interface OfferValidity {
  readonly validThrough: KyivDate;
  readonly validUntil: Date;
}

export interface OfferFacts {
  readonly id: string;
  readonly versionNo: number;
  readonly status: OfferStatus;
  readonly terms: OfferTerms;
  readonly term: (OfferValidity & { readonly letterDate: KyivDate }) | null;
  readonly sentAt: Date | null;
}

export interface OfferCaseFacts {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
  readonly verticalHasHeadHr: boolean;
}

export const isLapsed = (offer: OfferFacts, now: Date): boolean =>
  offer.status === 'SENT' &&
  offer.term !== null &&
  now.getTime() >= offer.term.validUntil.getTime();

export const effectiveStatus = (offer: OfferFacts, now: Date): OfferStatus =>
  isLapsed(offer, now) ? 'EXPIRED' : offer.status;

export const latestOffer = (offers: readonly OfferFacts[]): OfferFacts | null =>
  offers.reduce<OfferFacts | null>(
    (latest, offer) =>
      latest && latest.versionNo > offer.versionNo ? latest : offer,
    null,
  );
