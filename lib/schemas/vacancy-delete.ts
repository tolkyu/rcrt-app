import { z } from 'zod';
import { APPLICATION_CLOSE_COMMENT_MAX } from './application';
import { multilineText } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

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

const listedApplication = { applicationId: uuid, expectedVersion };

const eachApplicationOnce = <T extends { applicationId: string }>(items: T[]) =>
  new Set(items.map((item) => item.applicationId)).size === items.length;

const duplicate = { message: 'duplicate_application' };

const baseline = z.string().min(1).max(200).meta({
  description:
    'Opaque value from the delete preview. It covers every application of the vacancy, also the ones the caller cannot read. Send it back unchanged.',
});

export const deleteVacancySchema = z
  .object({
    expectedVersion,
    baseline,
    applications: z
      .array(
        z
          .object({
            ...listedApplication,
            decision: vacancyDeleteDecisionSchema,
          })
          .strict(),
      )
      .refine(eachApplicationOnce, duplicate)
      .meta({
        description:
          'One decision for every application the delete preview lists with `decidable: true`, with its stored version.',
      }),
    readOnlyApplications: z
      .array(z.object(listedApplication).strict())
      .refine(eachApplicationOnce, duplicate)
      .meta({
        description:
          'Every application the delete preview lists with `decidable: false`, with its stored version, so a change in a listed application is refused with 409 `STALE_STATE`. They go to the talent pool. Applications the caller cannot read are never listed here; they go to the pool too.',
      }),
  })
  .strict()
  .meta({ id: 'DeleteVacancy' });
export type DeleteVacancyInput = z.output<typeof deleteVacancySchema>;

export const vacancyDeletePreviewSchema = z
  .object({
    vacancyVersion: z.number().int().positive(),
    baseline,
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
