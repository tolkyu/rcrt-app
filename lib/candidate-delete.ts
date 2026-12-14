import type { QueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import {
  candidateDeletedSchema,
  type DeleteCandidateInput,
} from '@/lib/schemas/candidate-delete';

export type CandidateDeleteFailure =
  | 'blocked'
  | 'stale'
  | 'forbidden'
  | 'gone'
  | 'rateLimited'
  | 'mfaRequired'
  | 'invalid'
  | 'keyConflict'
  | 'network'
  | 'failed';

export const deleteCandidateRequest = (
  candidateId: string,
  body: DeleteCandidateInput,
  key: string,
) =>
  apiRequest(`/candidates/${encodeURIComponent(candidateId)}/delete`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: candidateDeletedSchema,
  });

export function classifyCandidateDeleteFailure(
  error: unknown,
): CandidateDeleteFailure {
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 409) {
    if (error.code === 'CANDIDATE_HAS_ACTIVE_APPLICATIONS') return 'blocked';
    if (error.code === 'STALE_STATE') return 'stale';
    if (error.code === 'IDEMPOTENCY_KEY_REUSED') return 'keyConflict';
  }
  if (error.status === 400) return 'invalid';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 401 && error.code === 'MFA_REQUIRED')
    return 'mfaRequired';
  return 'failed';
}

export const isRetryableCandidateDelete = (failure: CandidateDeleteFailure) =>
  failure === 'network' || failure === 'failed';

export function dropDeletedCandidate(client: QueryClient, candidateId: string) {
  client.removeQueries({ queryKey: queryKeys.candidate(candidateId) });
  for (const queryKey of [
    queryKeys.candidatesAll(),
    queryKeys.globalSearchAll(),
    queryKeys.vacanciesAll(),
    queryKeys.vacancyAll(),
  ])
    client.resetQueries({ queryKey }).catch(() => undefined);
}
