import { ApiError, apiRequest } from '@/lib/api-client';
import type { MergeCandidatesInput } from '@/lib/schemas/candidate-merge';

export type CandidateMergeFailure =
  | 'sameGroup'
  | 'stale'
  | 'crossVertical'
  | 'forbidden'
  | 'gone'
  | 'rateLimited'
  | 'mfaRequired'
  | 'invalid'
  | 'keyConflict'
  | 'network'
  | 'failed';

export const mergeCandidateRequest = async (
  duplicateId: string,
  body: MergeCandidatesInput,
  key: string,
  current: () => boolean = () => true,
) => {
  const { candidateCardSchema } = await import('@/lib/schemas/candidate-card');
  if (!current()) throw new DOMException('Retired operation', 'AbortError');
  return apiRequest(`/candidates/${encodeURIComponent(duplicateId)}/merge`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: candidateCardSchema,
  });
};

export function classifyCandidateMergeFailure(
  error: unknown,
): CandidateMergeFailure {
  if (error instanceof DOMException && error.name === 'AbortError') throw error;
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 409) {
    if (error.code === 'MERGE_ACTIVE_SAME_GROUP') return 'sameGroup';
    if (error.code === 'MERGE_CROSS_VERTICAL') return 'crossVertical';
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

interface MergeSide {
  readonly id: string;
  readonly createdAt?: string | undefined;
}

export function mergeSides<T extends MergeSide>(
  first: T,
  second: T,
): { winner: T; loser: T } | null {
  if (!first.createdAt || !second.createdAt) return null;
  const earlier =
    first.createdAt < second.createdAt ||
    (first.createdAt === second.createdAt && first.id < second.id);
  return earlier
    ? { winner: first, loser: second }
    : { winner: second, loser: first };
}
