import { z } from 'zod';
import { multilineReason } from './reason';
import { expectedVersion } from './vacancy';

export const CANDIDATE_MERGE_REASON_MAX = 500;

export const mergeCandidatesSchema = z
  .object({
    intoCandidateId: z.uuid().meta({
      description:
        'The record that stays (the earlier-created one, D156). The path id is the record that is merged into it and disappears.',
    }),
    expectedVersion: expectedVersion.meta({
      description:
        'Card `version` of the path candidate (the one merged away).',
    }),
    intoExpectedVersion: expectedVersion.meta({
      description:
        'Card `version` of the target candidate (`intoCandidateId`).',
    }),
    reason: multilineReason(CANDIDATE_MERGE_REASON_MAX).meta({
      description:
        'Mandatory multi-line reason (D113); kept only in the purgeable side row of the event, the audit row and the merged record.',
    }),
  })
  .strict()
  .meta({ id: 'MergeCandidates' });
export type MergeCandidatesInput = z.output<typeof mergeCandidatesSchema>;
