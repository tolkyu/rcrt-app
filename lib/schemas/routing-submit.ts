import { z } from 'zod';
import { ROUTING_WARNINGS } from '../routing-warnings';
import { acknowledgedWarnings } from './application';
import { uuid } from './uuid';

export const routingPreviewQuerySchema = z
  .object({
    candidateId: uuid,
    positionId: uuid,
    sourceApplicationId: uuid.optional().meta({
      description:
        'The closed application being returned to work; its vacancy is never chosen',
    }),
  })
  .strict();
export type RoutingPreviewQuery = z.output<typeof routingPreviewQuerySchema>;

export const routingPreviewSchema = z
  .object({
    choice: z
      .object({
        vacancyId: z.uuid(),
        number: z.string(),
        title: z.string(),
        teamLeadName: z.string(),
      })
      .strict()
      .nullable(),
    warnings: z.array(z.enum(ROUTING_WARNINGS)),
  })
  .strict()
  .meta({ id: 'RoutingPreview' });
export type RoutingPreview = z.output<typeof routingPreviewSchema>;

export const submitToPositionSchema = z
  .object({
    candidateId: uuid,
    positionId: uuid,
    expectedVacancyId: uuid.meta({
      description: 'The vacancy the caller saw in the preview',
    }),
    ownerId: uuid.optional(),
    acknowledged: acknowledgedWarnings,
  })
  .strict();
export type SubmitToPositionInput = z.output<typeof submitToPositionSchema>;
