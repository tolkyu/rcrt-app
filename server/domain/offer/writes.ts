import type { KyivDate } from '../pipeline/working-days';
import type { OfferSupersededCause } from '../../../lib/offer-options';
import type { OfferTerms, OfferValidity } from './model';
import type { OfferDeclineReason } from './rules';

export type OfferWrite =
  | {
      readonly type: 'drafted';
      readonly versionNo: number;
      readonly terms: OfferTerms;
    }
  | {
      readonly type: 'updated';
      readonly offerId: string;
      readonly terms: OfferTerms;
    }
  | (OfferValidity & {
      readonly type: 'letter_prepared';
      readonly offerId: string;
      readonly letterDate: KyivDate;
      readonly validityDays: number;
    })
  | { readonly type: 'sent'; readonly offerId: string; readonly sentAt: Date }
  | {
      readonly type: 'accepted';
      readonly offerId: string;
      readonly confirmedStartDate: KyivDate;
      readonly answeredOn: KyivDate;
      readonly acceptedAt: Date;
    }
  | {
      readonly type: 'declined';
      readonly offerId: string;
      readonly reasonCode: OfferDeclineReason;
      readonly comment: string | null;
      readonly answeredOn: KyivDate;
      readonly declinedAt: Date;
    }
  | {
      readonly type: 'expired';
      readonly offerId: string;
      readonly expiredAt: Date;
    }
  | {
      readonly type: 'superseded';
      readonly offerId: string;
      readonly cause: OfferSupersededCause;
      readonly comment: string | null;
    };
