import { ApiError, apiRequest, isSessionLoss } from '@/lib/api-client';

export type PoolAddFailure =
  | 'inGroup'
  | 'notOpen'
  | 'ownerRequired'
  | 'mismatch'
  | 'rateLimited'
  | 'forbidden'
  | 'gone'
  | 'network'
  | 'failed';

export const addFromPoolRequest = (
  vacancyId: string,
  candidateId: string,
  key: string,
) =>
  apiRequest('/applications', {
    method: 'POST',
    body: { candidateId, vacancyId },
    headers: { 'Idempotency-Key': key },
    schema: async () =>
      (await import('@/lib/schemas/application')).applicationSchema,
  });

export function classifyPoolAddFailure(error: unknown): PoolAddFailure {
  if (!(error instanceof ApiError)) return 'network';
  if (isSessionLoss(error)) return 'failed';
  if (error.status === 409) {
    if (error.code === 'ACTIVE_APPLICATION_IN_GROUP') return 'inGroup';
    if (error.code === 'VACANCY_NOT_OPEN') return 'notOpen';
    if (error.code === 'CANDIDATE_VERTICAL_MISMATCH') return 'mismatch';
    return 'failed';
  }
  if (error.status === 400 && error.code === 'OWNER_NOT_ELIGIBLE')
    return 'ownerRequired';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  return 'failed';
}
