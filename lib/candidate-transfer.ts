import { ApiError, apiRequest } from '@/lib/api-client';
import type { TransferCandidateInput } from '@/lib/schemas/candidate-transfer';

export type CandidateTransferFailure =
  | 'active'
  | 'stale'
  | 'owner'
  | 'forbidden'
  | 'gone'
  | 'rateLimited'
  | 'mfaRequired'
  | 'invalid'
  | 'keyConflict'
  | 'network'
  | 'failed';

export const transferCandidateRequest = (
  candidateId: string,
  body: TransferCandidateInput,
  key: string,
) =>
  apiRequest(`/candidates/${encodeURIComponent(candidateId)}/transfer`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: async () =>
      (await import('@/lib/schemas/candidate-transfer'))
        .candidateTransferredSchema,
  });

export function classifyCandidateTransferFailure(
  error: unknown,
): CandidateTransferFailure {
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 409) {
    if (error.code === 'CANDIDATE_HAS_ACTIVE_APPLICATIONS') return 'active';
    if (error.code === 'STALE_STATE') return 'stale';
    if (error.code === 'IDEMPOTENCY_KEY_REUSED') return 'keyConflict';
  }
  if (error.status === 400)
    return error.code === 'OWNER_NOT_ELIGIBLE' ? 'owner' : 'invalid';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 401 && error.code === 'MFA_REQUIRED')
    return 'mfaRequired';
  return 'failed';
}
