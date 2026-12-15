import { z } from 'zod';
import { CANDIDATE_SEARCH_MAX } from '../candidate-search';
import { hasNoNul } from '../vacancy-filters';
import { candidateCursorSchema } from './candidate';

export const VACANCY_POOL_PAGE_SIZE = 20;

export const vacancyPoolBodySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(CANDIDATE_SEARCH_MAX)
      .refine(hasNoNul, 'invalid_chars')
      .optional()
      .meta({
        description:
          'Optional name text (3+ characters) or phone number (5+ digits); contacts match only for callers who may read them. 400 `SEARCH_QUERY_TOO_SHORT` below the minimum. Sent in the body, never in a URL.',
      }),
    cursor: candidateCursorSchema.optional(),
  })
  .strict()
  .meta({ id: 'VacancyPoolBody' });
export type VacancyPoolBody = z.output<typeof vacancyPoolBodySchema>;

export const vacancyPoolItemSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    currentTitle: z.string().nullable(),
    currentCompany: z.string().nullable(),
    owner: z.object({
      id: z.uuid(),
      fullName: z.string(),
      isActive: z.boolean(),
    }),
    lastActivityAt: z.iso.datetime(),
  })
  .meta({ id: 'VacancyPoolItem' });
export type VacancyPoolItem = z.infer<typeof vacancyPoolItemSchema>;

export const vacancyPoolPageSchema = z
  .object({
    items: z.array(vacancyPoolItemSchema).max(VACANCY_POOL_PAGE_SIZE),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'VacancyPoolPage' });
export type VacancyPoolPage = z.infer<typeof vacancyPoolPageSchema>;
