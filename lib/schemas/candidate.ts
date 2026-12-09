import { z } from 'zod';
import { CANDIDATE_SEARCH_MAX } from '../candidate-search';
import {
  APPLICATION_STAGES,
  CANDIDATE_OPTIONS_MAX,
  CANDIDATE_SOURCE_CHANNELS,
} from '../candidate-options';
import { hasNoNul } from '../vacancy-filters';
import { uuid } from './uuid';

export const CANDIDATE_PAGE_SIZE = 50;
const TAG_MAX = 30;
const TAGS_MAX = 20;

const toList = <T>(value: T | T[]): T[] =>
  Array.isArray(value) ? value : [value];
/** Query strings carry one value or a repeated key; bodies carry an array. */
const oneOrMany = <S extends z.ZodType>(item: S, max: number) =>
  z.union([item, z.array(item).min(1).max(max)]).transform(toList);
const flag = z
  .union([z.literal(true), z.literal('true')])
  .transform(() => true);

export interface CandidateCursor {
  readonly lastActivityAt: Date;
  readonly id: string;
}

const CURSOR_TEXT = /^[A-Za-z0-9_-]{1,160}$/;
const cursor = z
  .string()
  .max(160)
  .refine((value) => CURSOR_TEXT.test(value), 'invalid_cursor')
  .meta({
    description:
      'Opaque, server-sealed `nextCursor` from the previous page; reuse it only with the same filters. Anything else is a 400.',
  });

const filterFields = {
  stage: oneOrMany(z.enum(APPLICATION_STAGES), APPLICATION_STAGES.length)
    .optional()
    .meta({
      description: 'Stage of an application the caller may open.',
    }),
  vacancyId: uuid.optional().meta({
    description:
      'A vacancy outside the caller’s reach gives an empty page, not an error.',
  }),
  verticalId: uuid.optional(),
  ownerId: uuid.optional(),
  source: oneOrMany(
    z.enum(CANDIDATE_SOURCE_CHANNELS),
    CANDIDATE_SOURCE_CHANNELS.length,
  ).optional(),
  tags: oneOrMany(z.string().min(1).max(TAG_MAX).refine(hasNoNul), TAGS_MAX)
    .optional()
    .meta({ description: 'Any of the tags (D147).' }),
  poolOnly: flag.optional().meta({
    description:
      '`true` lists candidates without an active application whose latest application did not end with a passed probation; 400 `not_available` for a caller who sees no pool status.',
  }),
};

export const candidateFiltersSchema = z
  .object(filterFields)
  .strict()
  .meta({ id: 'CandidateFilters' });
export type CandidateFilters = z.output<typeof candidateFiltersSchema>;

export const candidateListQuerySchema = z
  .object({ ...filterFields, cursor: cursor.optional() })
  .meta({ id: 'CandidateListQuery' });
export type CandidateListQuery = z.output<typeof candidateListQuerySchema>;

export const candidateSearchBodySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(CANDIDATE_SEARCH_MAX)
      .refine(hasNoNul, 'invalid_chars')
      .meta({
        description:
          'Name text (3+ characters) or a phone number (5+ digits). Contacts match only for callers who may read them; 400 `SEARCH_QUERY_TOO_SHORT` below the minimum.',
      }),
    filters: candidateFiltersSchema.default({}),
    cursor: cursor.optional(),
  })
  .strict()
  .meta({ id: 'CandidateSearchBody' });
export type CandidateSearchBody = z.output<typeof candidateSearchBodySchema>;

const participant = z.object({
  id: z.uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});

const probation = z.object({
  day: z.number().int().positive(),
  length: z.number().int().positive(),
  daysLeft: z.number().int().min(0),
});

export const candidateApplicationChipSchema = z
  .object({
    id: z.uuid(),
    stage: z.enum(APPLICATION_STAGES),
    vacancy: z.object({
      id: z.uuid(),
      number: z.string().regex(/^V-\d{4,19}$/),
      title: z.string(),
    }),
    probation: probation.optional().meta({
      description:
        'Only for an application at PROBATION that the caller may open.',
    }),
  })
  .meta({ id: 'CandidateApplicationChip' });

export const candidateListItemSchema = z
  .object({
    id: z.uuid(),
    publicNo: z.string().regex(/^[1-9]\d{0,18}$/),
    fullName: z.string(),
    currentTitle: z.string().nullable(),
    currentCompany: z.string().nullable(),
    owner: participant,
    sourceChannel: z.enum(CANDIDATE_SOURCE_CHANNELS).nullable(),
    tags: z.array(z.string()),
    applications: z.array(candidateApplicationChipSchema).meta({
      description:
        'Active applications the caller may open, newest stage first, at most 5.',
    }),
    lastActivityAt: z.iso.datetime(),
    status: z.enum(['ACTIVE', 'POOL']).optional().meta({
      description:
        'Omitted for callers who read the candidate only through an application (Team Lead, HR, Head HR, a Recruiter of an application only).',
    }),
  })
  .meta({ id: 'CandidateListItem' });
export type CandidateListItem = z.infer<typeof candidateListItemSchema>;

export const candidatePageSchema = z
  .object({
    items: z.array(candidateListItemSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'CandidatePage' });
export type CandidatePage = z.infer<typeof candidatePageSchema>;

export const candidateFilterOptionsSchema = z
  .object({
    verticals: z.array(z.object({ id: z.uuid(), name: z.string() })),
    owners: z.array(participant).max(CANDIDATE_OPTIONS_MAX),
    vacancies: z
      .array(
        z.object({
          id: z.uuid(),
          number: z.string().regex(/^V-\d{4,19}$/),
          title: z.string(),
        }),
      )
      .max(CANDIDATE_OPTIONS_MAX),
  })
  .meta({ id: 'CandidateFilterOptions' });
export type CandidateFilterOptions = z.infer<
  typeof candidateFilterOptionsSchema
>;
