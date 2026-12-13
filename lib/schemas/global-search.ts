import { z } from 'zod';
import { CANDIDATE_SEARCH_MAX } from '../candidate-search';
import { hasNoNul } from '../no-nul';
import { VACANCY_STATUSES } from '../vacancy-filters';

export const GLOBAL_SEARCH_LIMIT = 10;

export const globalSearchBodySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(CANDIDATE_SEARCH_MAX)
      .refine(hasNoNul, 'invalid_chars')
      .meta({
        description:
          'Name text (3+ characters), a phone number (5+ digits) or a vacancy number such as V-0012. Contacts match only for callers who may read them; 400 `SEARCH_QUERY_TOO_SHORT` below the minimum.',
      }),
  })
  .strict()
  .meta({ id: 'GlobalSearchBody' });
export type GlobalSearchBody = z.output<typeof globalSearchBodySchema>;

export const paletteCandidateSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    currentTitle: z.string().nullable(),
    currentCompany: z.string().nullable(),
  })
  .meta({ id: 'PaletteCandidate' });
export type PaletteCandidate = z.output<typeof paletteCandidateSchema>;

export const paletteVacancySchema = z
  .object({
    id: z.uuid(),
    number: z.string().regex(/^V-\d{4,19}$/),
    title: z.string(),
    status: z.enum(VACANCY_STATUSES),
  })
  .meta({ id: 'PaletteVacancy' });
export type PaletteVacancy = z.output<typeof paletteVacancySchema>;

export const globalSearchResultSchema = z
  .object({
    candidates: z.array(paletteCandidateSchema).max(GLOBAL_SEARCH_LIMIT),
    vacancies: z.array(paletteVacancySchema).max(GLOBAL_SEARCH_LIMIT),
  })
  .meta({
    id: 'GlobalSearchResult',
    description:
      'Up to 10 candidates ordered by name similarity and up to 10 vacancies from the caller’s scope. No total is returned.',
  });
export type GlobalSearchResult = z.output<typeof globalSearchResultSchema>;
