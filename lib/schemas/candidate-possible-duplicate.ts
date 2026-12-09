import { z } from 'zod';
import { createCandidateSchema } from './candidate-create';
import { uuid } from './uuid';

export const POSSIBLE_DUPLICATE_LIMIT = 5;
export const POSSIBLE_DUPLICATE_RATE_LIMIT = {
  perUser: 60,
  windowSeconds: 60,
} as const;
export const POSSIBLE_DUPLICATE_SIGNALS = [
  'PHONE',
  'EMAIL',
  'LINKEDIN',
] as const;

export const possibleDuplicatesQuerySchema = createCandidateSchema
  .pick({ fullName: true, email: true, phone: true, linkedinUrl: true })
  .extend({
    candidateId: uuid.optional().meta({
      description:
        'The candidate being edited; it never matches itself. Omit for a draft.',
    }),
  })
  .strict()
  .meta({ id: 'PossibleDuplicatesQuery' });
export type PossibleDuplicatesQuery = z.output<
  typeof possibleDuplicatesQuerySchema
>;

export const possibleDuplicateSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    currentTitle: z.string().nullable(),
    currentCompany: z.string().nullable(),
    matchedOn: z.array(z.enum(POSSIBLE_DUPLICATE_SIGNALS)).min(1),
  })
  .meta({ id: 'PossibleDuplicate' });
export type PossibleDuplicate = z.infer<typeof possibleDuplicateSchema>;

export const possibleDuplicatesSchema = z
  .object({
    items: z.array(possibleDuplicateSchema).max(POSSIBLE_DUPLICATE_LIMIT),
  })
  .meta({ id: 'PossibleDuplicates' });
export type PossibleDuplicates = z.infer<typeof possibleDuplicatesSchema>;
