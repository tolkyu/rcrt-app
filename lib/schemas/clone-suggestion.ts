import { z } from 'zod';
import { candidateCursorSchema } from './candidate';

export const CLONE_SUGGESTION_PAGE_SIZE = 20;

export const cloneSuggestionQuerySchema = z
  .object({ cursor: candidateCursorSchema.optional() })
  .strict()
  .meta({ id: 'CloneSuggestionQuery' });
export type CloneSuggestionQuery = z.output<typeof cloneSuggestionQuerySchema>;

export const cloneSuggestionSchema = z
  .strictObject({
    id: z.uuid(),
    fullName: z.string(),
    currentTitle: z.string().nullable(),
    formerEmployee: z.boolean(),
    reason: z.string(),
    rejectedOn: z.iso.date(),
  })
  .meta({ id: 'CloneSuggestion' });
export type CloneSuggestion = z.infer<typeof cloneSuggestionSchema>;

export const cloneSuggestionPageSchema = z
  .strictObject({
    items: z.array(cloneSuggestionSchema).max(CLONE_SUGGESTION_PAGE_SIZE),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'CloneSuggestionPage' });
export type CloneSuggestionPage = z.infer<typeof cloneSuggestionPageSchema>;
