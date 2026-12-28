import { z } from 'zod';
import {
  OFFER_BLOCK_REASONS,
  OFFER_GROSS_NET,
  OFFER_PAY_PERIODS,
  OFFER_STATUSES,
  OFFER_SUPERSEDED_CAUSES,
  OFFER_VIEW_STATES,
} from '../offer-options';
import { VACANCY_SALARY_CURRENCIES } from '../vacancy-options';

export const OFFER_ACTIONS = [
  'CREATE',
  'NEW_VERSION',
  'REPLACE_SENT',
  'REPLACE_ACCEPTED',
  'EDIT',
  'FORM_LETTER',
  'MARK_SENT',
  'ACCEPT',
  'DECLINE',
] as const;
export const OFFER_WARNINGS = ['SALARY_OUTSIDE_RANGE', 'PLACES_TAKEN'] as const;

const termsSchema = z
  .strictObject({
    amountMinor: z.string().regex(/^[1-9]\d*$/),
    currency: z.enum(VACANCY_SALARY_CURRENCIES),
    grossNet: z.enum(OFFER_GROSS_NET),
    period: z.enum(OFFER_PAY_PERIODS),
    startDate: z.iso.date(),
    probationDays: z.number().int(),
    additionalTerms: z.string().optional(),
  })
  .meta({ id: 'OfferTerms' });

const versionSchema = z
  .strictObject({
    id: z.uuid(),
    versionNo: z.number().int().positive(),
    state: z.enum(OFFER_STATUSES),
    supersededCause: z.enum(OFFER_SUPERSEDED_CAUSES).optional(),
    terms: termsSchema.optional(),
    letter: z
      .strictObject({
        letterDate: z.iso.date(),
        validThrough: z.iso.date(),
        signerName: z.string(),
      })
      .optional(),
    sentAt: z.iso.datetime().optional(),
    confirmedStartDate: z.iso.date().optional(),
    decline: z
      .strictObject({
        reasonCode: z.string(),
        comment: z.string().optional(),
      })
      .optional(),
  })
  .meta({ id: 'OfferVersion' });

const blockedOfferActionSchema = z
  .strictObject({
    action: z.enum(OFFER_ACTIONS),
    reason: z.enum(OFFER_BLOCK_REASONS),
  })
  .meta({ id: 'BlockedOfferAction' });

export const offerViewSchema = z
  .strictObject({
    applicationVersion: z.number().int().positive(),
    state: z.enum(OFFER_VIEW_STATES).meta({
      description:
        '`PREPARING`: the latest version is a draft that the caller may not read.',
    }),
    versions: z.array(versionSchema),
    actions: z.array(z.enum(OFFER_ACTIONS)),
    blocked: z.array(blockedOfferActionSchema).optional().meta({
      description:
        'Why an action is missing from `actions`; only for a caller who may send offers.',
    }),
    warnings: z.array(z.enum(OFFER_WARNINGS)),
    defaults: z.strictObject({ probationDays: z.number().int() }).optional(),
    message: z.strictObject({ validThrough: z.iso.date() }).optional(),
    cancellation: z.strictObject({ letterDate: z.iso.date() }).optional(),
  })
  .meta({ id: 'OfferView' });
export type OfferView = z.output<typeof offerViewSchema>;
export type OfferVersionView = OfferView['versions'][number];
