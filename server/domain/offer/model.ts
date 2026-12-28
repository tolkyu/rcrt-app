import type {
  OFFER_GROSS_NET,
  OFFER_PAY_PERIODS,
  OfferStatus,
} from '../../../lib/offer-options';
import type { VACANCY_SALARY_CURRENCIES } from '../../../lib/vacancy-options';
import type { Stage, VacancyStatus } from '../../authz/types';
import type { KyivDate } from '../pipeline/working-days';

export type { OfferStatus };

export interface OfferTerms {
  readonly amountMinor: bigint;
  readonly currency: (typeof VACANCY_SALARY_CURRENCIES)[number];
  readonly grossNet: (typeof OFFER_GROSS_NET)[number];
  readonly period: (typeof OFFER_PAY_PERIODS)[number];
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

export type OfferLifecycle = Pick<OfferFacts, 'id' | 'status' | 'term'>;

export interface OfferStateFacts {
  readonly status: OfferStatus;
  readonly term: Pick<OfferValidity, 'validUntil'> | null;
}

export interface OfferCaseFacts {
  readonly stage: Stage;
  readonly vacancyStatus: VacancyStatus;
  readonly vacancyDeleted: boolean;
  readonly verticalHasHeadHr: boolean;
}

export const isLapsed = (offer: OfferStateFacts, now: Date): boolean =>
  offer.status === 'SENT' &&
  offer.term !== null &&
  now.getTime() >= offer.term.validUntil.getTime();

export const effectiveStatus = (
  offer: OfferStateFacts,
  now: Date,
): OfferStatus => (isLapsed(offer, now) ? 'EXPIRED' : offer.status);

export const latestOffer = <T extends Pick<OfferFacts, 'versionNo'>>(
  offers: readonly T[],
): T | null =>
  offers.reduce<T | null>(
    (latest, offer) =>
      latest && latest.versionNo > offer.versionNo ? latest : offer,
    null,
  );
