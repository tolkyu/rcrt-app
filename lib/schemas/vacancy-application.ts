import { z } from 'zod';
import {
  ACTIVE_APPLICATION_STAGES,
  APPLICATION_STAGES,
} from '../candidate-options';

export const VACANCY_APPLICATION_PAGE_SIZE = 25;
export const VACANCY_APPLICATION_STATES = ['active', 'closed'] as const;
export type VacancyApplicationState =
  (typeof VACANCY_APPLICATION_STATES)[number];

const CURSOR_TEXT = /^[A-Za-z0-9_-]{1,160}$/;

export const vacancyApplicationQuerySchema = z
  .strictObject({
    state: z.enum(VACANCY_APPLICATION_STATES).default('active').meta({
      description:
        '`active` lists applications still in progress, `closed` the finished ones (rejected, withdrawn, probation passed or failed).',
    }),
    cursor: z
      .string()
      .max(160)
      .refine((value) => CURSOR_TEXT.test(value), 'invalid_cursor')
      .optional()
      .meta({
        description:
          'Opaque, server-sealed `nextCursor` from the previous page; reuse it only with the same vacancy and `state`. Anything else is a 400.',
      }),
  })
  .strict();
export type VacancyApplicationQuery = z.output<
  typeof vacancyApplicationQuerySchema
>;

const probation = z.strictObject({
  day: z.number().int().positive(),
  length: z.number().int().positive(),
  daysLeft: z.number().int().min(0),
});

export const vacancyApplicationItemSchema = z
  .strictObject({
    id: z.uuid(),
    candidate: z.strictObject({
      id: z.uuid().nullable().meta({
        description:
          'Null when the caller may not open the candidate card: no link, name only.',
      }),
      number: z.string().regex(/^[1-9]\d{0,18}$/),
      fullName: z.string().nullable().meta({
        description: 'Null for a deleted or purged candidate.',
      }),
    }),
    stage: z.enum(APPLICATION_STAGES),
    owner: z.strictObject({
      id: z.uuid(),
      fullName: z.string(),
      isActive: z.boolean(),
    }),
    lastActivityAt: z.iso.datetime(),
    probation: probation.optional().meta({
      description: 'Only for an application at PROBATION.',
    }),
  })
  .refine(
    (row) => row.probation === undefined || row.stage === 'PROBATION',
    'invalid_probation',
  )
  .meta({ id: 'VacancyApplicationItem' });
export type VacancyApplicationItem = z.output<
  typeof vacancyApplicationItemSchema
>;

export const vacancyApplicationPageSchema = z
  .strictObject({
    items: z
      .array(vacancyApplicationItemSchema)
      .max(VACANCY_APPLICATION_PAGE_SIZE),
    nextCursor: z.string().regex(CURSOR_TEXT).max(160).nullable(),
  })
  .meta({ id: 'VacancyApplicationPage' });
export type VacancyApplicationPage = z.output<
  typeof vacancyApplicationPageSchema
>;

export const vacancyStageCountsSchema = z
  .strictObject({
    stages: z
      .array(
        z.strictObject({
          stage: z.enum(ACTIVE_APPLICATION_STAGES),
          count: z.number().int().min(0),
        }),
      )
      .length(ACTIVE_APPLICATION_STAGES.length),
    closed: z.number().int().min(0),
  })
  .refine(
    (value) =>
      value.stages.every(
        (row, index) => row.stage === ACTIVE_APPLICATION_STAGES[index],
      ),
    'invalid_stage_order',
  )
  .meta({
    id: 'VacancyStageCounts',
    description:
      'Applications the caller may open, per active stage in pipeline order, plus the number of finished ones. Never an unscoped total.',
  });
export type VacancyStageCounts = z.output<typeof vacancyStageCountsSchema>;
