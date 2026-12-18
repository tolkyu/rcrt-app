import { z } from 'zod';
import { APPLICATION_STAGES } from '../candidate-options';
import { multilineText } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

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

export const applicationOwnersSchema = z
  .object({
    items: z.array(z.object({ id: z.uuid(), fullName: z.string() }).strict()),
    defaultOwnerId: z.uuid().nullable(),
  })
  .strict();
export type ApplicationOwners = z.output<typeof applicationOwnersSchema>;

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

export const APPLICATION_CLOSE_COMMENT_MAX = 500;

export const rejectionReasonOptionSchema = z
  .object({
    code: z.string(),
    label: z.string(),
    requiresComment: z.boolean(),
  })
  .strict()
  .meta({ id: 'RejectionReasonOption' });
export type RejectionReasonOption = z.output<
  typeof rejectionReasonOptionSchema
>;

export const rejectionReasonOptionsSchema = z
  .object({ items: z.array(rejectionReasonOptionSchema) })
  .strict()
  .meta({ id: 'RejectionReasonOptions' });
export type RejectionReasonOptions = z.output<
  typeof rejectionReasonOptionsSchema
>;

const closeComment = multilineText(APPLICATION_CLOSE_COMMENT_MAX)
  .transform((value) => value || undefined)
  .optional();

export const applicationIdParamsSchema = z.object({ applicationId: uuid });

export const rejectApplicationSchema = z
  .object({
    expectedVersion,
    reasonCode: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]*$/)
      .max(60)
      .meta({
        description:
          'Code of an active rejection reason (PRD §6.4). The code OTHER requires a comment (Q-118).',
      }),
    comment: closeComment.meta({
      description:
        'Free text of the decision (D113); kept only in the purgeable side row of the event.',
    }),
  })
  .strict()
  .meta({ id: 'RejectApplication' });
export type RejectApplicationInput = z.output<typeof rejectApplicationSchema>;

export const withdrawApplicationSchema = z
  .object({
    expectedVersion,
    comment: closeComment.meta({
      description:
        'Free text of the withdrawal (D113); kept only in the purgeable side row of the event.',
    }),
  })
  .strict()
  .meta({ id: 'WithdrawApplication' });
export type WithdrawApplicationInput = z.output<
  typeof withdrawApplicationSchema
>;
