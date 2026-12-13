import { z } from 'zod';
import { APPLICATION_CLOSE_COMMENT_MAX } from './application';
import { multilineText } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

export const VACANCY_DELETE_APPLICATIONS_MAX = 5000;

const reasonCode = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]*$/)
  .max(60)
  .meta({
    description:
      'Code of an active rejection reason offered in the reject form. The code OTHER requires a comment (Q-118).',
  });

const comment = multilineText(APPLICATION_CLOSE_COMMENT_MAX)
  .transform((value) => value || undefined)
  .optional();

export const vacancyDeleteDecisionSchema = z
  .discriminatedUnion('action', [
    z.object({ action: z.literal('POOL') }).strict(),
    z.object({ action: z.literal('REJECT'), reasonCode, comment }).strict(),
  ])
  .meta({
    id: 'VacancyDeleteDecision',
    description:
      'POOL closes the application with the system reason «Вакансію видалено» so the candidate returns to the talent pool; REJECT closes it with an offered rejection reason (T23).',
  });
export type VacancyDeleteDecision = z.output<
  typeof vacancyDeleteDecisionSchema
>;

export const deleteVacancySchema = z
  .object({
    expectedVersion,
    applications: z
      .array(
        z
          .object({
            applicationId: uuid,
            expectedVersion,
            decision: vacancyDeleteDecisionSchema,
          })
          .strict(),
      )
      .max(VACANCY_DELETE_APPLICATIONS_MAX)
      .refine(
        (items) =>
          new Set(items.map((item) => item.applicationId)).size ===
          items.length,
        { message: 'duplicate_application' },
      )
      .meta({
        description:
          'One decision for every application the caller may decide (the response of the delete preview lists them with `decidable: true`), with its stored version. Applications the caller cannot read, or reads without owning them, are not listed and go to the talent pool automatically.',
      }),
  })
  .strict()
  .meta({ id: 'DeleteVacancy' });
export type DeleteVacancyInput = z.output<typeof deleteVacancySchema>;

export const vacancyDeletePreviewSchema = z
  .object({
    vacancyVersion: z.number().int().positive(),
    rejectionReasons: z.array(
      z
        .object({
          code: z.string(),
          label: z.string(),
          requiresComment: z.boolean(),
        })
        .strict(),
    ),
    applications: z.array(
      z
        .object({
          id: z.uuid(),
          version: z.number().int().positive(),
          candidate: z.object({ id: z.uuid(), fullName: z.string() }).strict(),
          owner: z.object({ id: z.uuid(), fullName: z.string() }).strict(),
          decidable: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict()
  .meta({ id: 'VacancyDeletePreview' });
export type VacancyDeletePreview = z.output<typeof vacancyDeletePreviewSchema>;
