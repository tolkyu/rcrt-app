import type { OfferFacts } from '../../domain/offer/model';
import type { LockedOfferTerms } from '../../repositories/offer';

export function toOfferFacts(row: LockedOfferTerms): OfferFacts {
  const { letterDate, validThrough, validUntil, salaryAmountMinor } = row;
  if (salaryAmountMinor === null) throw new Error('PURGED_OFFER_IN_WRITE');
  return {
    id: row.id,
    versionNo: row.versionNo,
    status: row.status,
    terms: {
      amountMinor: salaryAmountMinor,
      currency: row.salaryCurrency,
      grossNet: row.grossNet,
      period: row.payPeriod,
      startDate: row.startDate,
      probationDays: row.probationDays,
      additionalTerms: row.additionalTerms,
    },
    term:
      letterDate && validThrough && validUntil
        ? { letterDate, validThrough, validUntil }
        : null,
    sentAt: row.sentAt,
  };
}
