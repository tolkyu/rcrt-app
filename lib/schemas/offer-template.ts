import { z } from 'zod';
import { OFFER_TEMPLATE_LINE_MAX } from '../offer-options';
import { line, optionalLine } from './polygraph';
import { richTextDocSchema } from './rich-text';

const fields = {
  body: richTextDocSchema,
  companyName: optionalLine(OFFER_TEMPLATE_LINE_MAX),
  signerTitle: line(OFFER_TEMPLATE_LINE_MAX),
};

export const saveOfferTemplateSchema = z
  .strictObject({
    expectedVersion: z.number().int().min(0).meta({
      description:
        '0 creates the template; otherwise the version that was read.',
    }),
    ...fields,
  })
  .meta({ id: 'SaveOfferTemplate' });
export type SaveOfferTemplateInput = z.input<typeof saveOfferTemplateSchema>;

export const offerTemplateSchema = z
  .object({ ...fields, version: z.number().int().positive() })
  .meta({ id: 'OfferTemplate' });
export type OfferTemplate = z.output<typeof offerTemplateSchema>;

export const offerTemplateResponseSchema = offerTemplateSchema.nullable();

export const pdfFileSchema = z
  .custom<Uint8Array>((value) => value instanceof Uint8Array)
  .meta({ type: 'string', format: 'binary' });
