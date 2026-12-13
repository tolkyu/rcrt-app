import { ApiError, apiRequest } from '@/lib/api-client';
import { vacancyDetailSchema } from '@/lib/schemas/vacancy';

export type CloneFailure =
  | 'draftLimit'
  | 'rateLimited'
  | 'gone'
  | 'forbidden'
  | 'mfaRequired'
  | 'failed';

export const cloneVacancyRequest = (sourceId: string, key: string) =>
  apiRequest(`/vacancies/${encodeURIComponent(sourceId)}/clone`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    schema: vacancyDetailSchema,
  });

export function classifyCloneFailure(error: unknown): CloneFailure {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.status === 409 && error.code === 'DRAFT_LIMIT_REACHED')
    return 'draftLimit';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 404) return 'gone';
  if (error.status === 403) return 'forbidden';
  if (error.status === 401 && error.code === 'MFA_REQUIRED')
    return 'mfaRequired';
  return 'failed';
}
