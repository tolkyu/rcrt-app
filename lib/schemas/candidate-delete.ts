import { z } from 'zod';
import { multilineReason } from './reason';
import { expectedVersion } from './vacancy';

export const CANDIDATE_DELETE_REASON_MAX = 500;

export const deleteCandidateSchema = z
  .object({
    expectedVersion: expectedVersion.meta({
      description: 'Card `version` of the candidate.',
    }),
    reason: multilineReason(CANDIDATE_DELETE_REASON_MAX).meta({
      description:
        'Mandatory multi-line reason (D113); kept only in the purgeable side row of the event, the audit row and the deleted record.',
    }),
  })
  .strict()
  .meta({ id: 'DeleteCandidate' });
export type DeleteCandidateInput = z.output<typeof deleteCandidateSchema>;

export const candidateDeletedSchema = z
  .object({ id: z.uuid() })
  .meta({ id: 'CandidateDeleted' });
