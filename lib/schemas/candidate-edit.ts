import type { z } from 'zod';
import { CANDIDATE_EDIT_FIELDS } from '../candidate-options';
import { createCandidateSchema } from './candidate-create';
import { expectedVersion } from './vacancy';

export const updateCandidateSchema = createCandidateSchema
  .omit({ verticalId: true, sourcerId: true })
  .partial()
  .extend({ expectedVersion })
  .strict()
  .refine(
    (value) =>
      CANDIDATE_EDIT_FIELDS.some((field) => value[field] !== undefined),
    { path: [], message: 'empty_patch' },
  )
  .meta({
    id: 'UpdateCandidate',
    description:
      'Omission keeps a field, null clears an optional one, a value replaces it. `verticalId`, `sourcerId`, `ownerId`, `createdBy`, `publicNo` and any unknown key answer 400 (a transfer is a separate action). `expectedVersion` must match even for a no-op.',
  });
export type UpdateCandidateInput = z.output<typeof updateCandidateSchema>;
