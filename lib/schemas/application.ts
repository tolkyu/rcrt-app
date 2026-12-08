import { z } from 'zod';
import { APPLICATION_STAGES } from '../candidate-options';
import { uuid } from './uuid';

export const createApplicationSchema = z
  .object({
    candidateId: uuid,
    vacancyId: uuid,
    ownerId: uuid.optional().meta({
      description:
        'Responsible recruiter. Allowed only when the candidate has no eligible default owner (the sourcer, else the candidate owner); then it must be an active, activated Recruiter or Head Recruiter of the candidate vertical',
    }),
  })
  .strict();
export type CreateApplicationInput = z.output<typeof createApplicationSchema>;

export const applicationSchema = z
  .object({
    id: z.uuid(),
    candidateId: z.uuid(),
    vacancyId: z.uuid(),
    verticalId: z.uuid(),
    positionId: z.uuid().nullable(),
    stage: z.enum(APPLICATION_STAGES),
    ownerId: z.uuid(),
    sourcerId: z.uuid(),
    sourceType: z.enum(['DIRECT', 'POSITION', 'ROUTED']),
    version: z.number().int().positive(),
    stageEnteredAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type ApplicationDto = z.output<typeof applicationSchema>;
