import { z } from 'zod';
import { PROBATION_ACTIONS, PROBATION_STATUSES } from '../probation-options';
import { probationProgressSchema } from './probation-progress';

export const probationViewSchema = z
  .strictObject({
    applicationVersion: z.number().int().positive().meta({
      description: 'Send it back as `expectedVersion` with an action.',
    }),
    plannedFirstDay: z.iso.date().nullable().meta({
      description: 'Start date of the accepted offer.',
    }),
    acceptedOn: z.iso.date().nullable().meta({
      description:
        'Kyiv day the offer was accepted: the earliest start date of a correction.',
    }),
    createdOn: z.iso.date().meta({
      description:
        'Kyiv day the application was created: the earliest start date of a correction without an accepted offer.',
    }),
    plannedDays: z.number().int().positive().nullable().meta({
      description: 'Probation length of the accepted offer.',
    }),
    probation: z
      .strictObject({
        status: z.enum(PROBATION_STATUSES),
        startDate: z.iso.date(),
        days: z.number().int().positive(),
        plannedEndDate: z.iso.date(),
        actualEndDate: z.iso.date().nullable(),
        progress: probationProgressSchema.nullable(),
      })
      .nullable(),
    reason: z
      .strictObject({ code: z.string(), label: z.string() })
      .nullable()
      .meta({ description: 'Why the probation failed or never started.' }),
    comment: z.string().nullable().meta({
      description: 'Comment of the latest probation event.',
    }),
    actions: z.array(
      z.strictObject({
        action: z.enum(PROBATION_ACTIONS),
        disabledFrom: z.iso.date().nullable().meta({
          description: 'The action is shown but opens on this date.',
        }),
        commentRequired: z.boolean(),
      }),
    ),
    placesTaken: z.boolean(),
  })
  .meta({ id: 'ProbationView' });
export type ProbationView = z.output<typeof probationViewSchema>;
