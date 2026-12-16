import { z } from 'zod';
import { multilineReason } from './reason';
import { expectedVersion } from './vacancy';

export const CANDIDATE_TRANSFER_REASON_MAX = 500;

export const transferCandidateSchema = z
  .object({
    expectedVersion: expectedVersion.meta({
      description: 'Card `version` of the candidate.',
    }),
    toVerticalId: z.uuid().meta({
      description: 'Target vertical; must differ from the current one.',
    }),
    newOwnerId: z.uuid().meta({
      description:
        'New owner: an active Recruiter or Head Recruiter of the target vertical.',
    }),
    reason: multilineReason(CANDIDATE_TRANSFER_REASON_MAX).meta({
      description:
        'Mandatory multi-line reason (D113); kept only in the purgeable side row of the event and in the audit row.',
    }),
  })
  .strict()
  .meta({ id: 'TransferCandidate' });
export type TransferCandidateInput = z.output<typeof transferCandidateSchema>;

export const candidateTransferOptionsSchema = z
  .object({
    verticals: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        owners: z.array(z.object({ id: z.uuid(), fullName: z.string() })),
      }),
    ),
  })
  .meta({ id: 'CandidateTransferOptions' });
export type CandidateTransferOptions = z.output<
  typeof candidateTransferOptionsSchema
>;

export const candidateTransferredSchema = z
  .object({
    id: z.uuid(),
    verticalId: z.uuid().meta({ description: 'The target vertical.' }),
  })
  .meta({ id: 'CandidateTransferred' });
export type CandidateTransferred = z.output<typeof candidateTransferredSchema>;
