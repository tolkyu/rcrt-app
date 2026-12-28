import { z } from 'zod';
import {
  OFFER_ADDITIONAL_TERMS_MAX,
  OFFER_COMMENT_MAX,
  OFFER_GROSS_NET,
  OFFER_PAY_PERIODS,
} from '../offer-options';
import { VACANCY_SALARY_CURRENCIES } from '../vacancy-options';
import { multilineText } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

export const offerTermsInputSchema = z
  .strictObject({
    amountMinor: z
      .string()
      .regex(/^(?:0|[1-9]\d{0,14})$/)
      .meta({
        description: 'Salary in minor units as a digit string, above zero.',
      }),
    currency: z.enum(VACANCY_SALARY_CURRENCIES),
    grossNet: z.enum(OFFER_GROSS_NET),
    period: z.enum(OFFER_PAY_PERIODS),
    startDate: z.iso.date(),
    probationDays: z.number().int(),
    additionalTerms: multilineText(OFFER_ADDITIONAL_TERMS_MAX).nullish(),
  })
  .meta({ id: 'OfferTermsInput' });
export type OfferTermsInput = z.output<typeof offerTermsInputSchema>;

export const createOfferVersionSchema = z
  .strictObject({
    expectedVersion,
    terms: offerTermsInputSchema.optional().meta({
      description:
        'Required for the first version; without it a new version copies the last one.',
    }),
    comment: multilineText(OFFER_COMMENT_MAX).optional().meta({
      description:
        'Required over an accepted version; stored with it, never in history or audit.',
    }),
  })
  .meta({ id: 'CreateOfferVersion' });
export type CreateOfferVersionInput = z.output<typeof createOfferVersionSchema>;

export const updateOfferDraftSchema = z
  .strictObject({
    expectedVersion,
    offerId: uuid,
    terms: offerTermsInputSchema,
  })
  .meta({ id: 'UpdateOfferDraft' });
export type UpdateOfferDraftInput = z.output<typeof updateOfferDraftSchema>;

export const formOfferLetterSchema = z
  .strictObject({
    expectedVersion,
    offerId: uuid,
    letterDate: z.iso.date(),
    signerId: uuid.optional().meta({
      description:
        'Required for an Admin who is not Head HR of the vertical; the printed name is theirs.',
    }),
  })
  .meta({ id: 'FormOfferLetter' });
export type FormOfferLetterInput = z.output<typeof formOfferLetterSchema>;

export const markOfferSentSchema = z
  .strictObject({ expectedVersion, offerId: uuid })
  .meta({ id: 'MarkOfferSent' });
export type MarkOfferSentInput = z.output<typeof markOfferSentSchema>;

export const acceptOfferSchema = z
  .strictObject({
    expectedVersion,
    offerId: uuid,
    confirmedStartDate: z.iso.date(),
  })
  .meta({ id: 'AcceptOffer' });
export type AcceptOfferInput = z.output<typeof acceptOfferSchema>;

export const declineOfferSchema = z
  .strictObject({
    expectedVersion,
    offerId: uuid,
    reasonCode: z.string().max(60).meta({
      description:
        'OFFER_DECLINED_BY_CANDIDATE, SALARY_MISMATCH or OTHER. OTHER requires a comment.',
    }),
    comment: multilineText(OFFER_COMMENT_MAX).optional(),
  })
  .meta({ id: 'DeclineOffer' });
export type DeclineOfferInput = z.output<typeof declineOfferSchema>;

export const offerSignersSchema = z
  .strictObject({
    items: z.array(z.strictObject({ id: z.uuid(), fullName: z.string() })),
  })
  .meta({ id: 'OfferSigners' });
export type OfferSigners = z.output<typeof offerSignersSchema>;

export const offerVersionParamsSchema = z.object({
  applicationId: uuid,
  offerId: uuid,
});

export const offerPreviewQuerySchema = z.strictObject({
  signerId: uuid.optional().meta({
    description:
      'Signer to print, by the same rule as `signerId` of the letter. Without it the caller, or the only signer.',
  }),
});
