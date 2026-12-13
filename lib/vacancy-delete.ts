import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import {
  vacancyDeletedSchema,
  type VacancyDetail,
} from '@/lib/schemas/vacancy';
import {
  vacancyDeletePreviewSchema,
  type DeleteVacancyInput,
} from '@/lib/schemas/vacancy-delete';
import type { QueryClient } from '@tanstack/react-query';

export type DeleteFailure =
  | 'stale'
  | 'blocked'
  | 'draft'
  | 'forbidden'
  | 'gone'
  | 'rateLimited'
  | 'mfaRequired'
  | 'invalid'
  | 'keyConflict'
  | 'network'
  | 'failed';

export const fetchDeletePreview = (vacancyId: string, signal: AbortSignal) =>
  apiRequest(`/vacancies/${encodeURIComponent(vacancyId)}/delete-preview`, {
    schema: vacancyDeletePreviewSchema,
    signal,
  });

export const deleteVacancyRequest = (
  vacancyId: string,
  body: DeleteVacancyInput,
  key: string,
) =>
  apiRequest(`/vacancies/${encodeURIComponent(vacancyId)}/delete`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: vacancyDeletedSchema,
  });

export function classifyDeleteFailure(error: unknown): DeleteFailure {
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 409) {
    if (error.code === 'STALE_STATE') return 'stale';
    if (error.code === 'VACANCY_HAS_ACTIVE_APPLICATIONS') return 'blocked';
    if (error.code === 'VACANCY_IS_DRAFT') return 'draft';
    if (error.code === 'IDEMPOTENCY_KEY_REUSED') return 'keyConflict';
  }
  if (error.status === 400) return 'invalid';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 404) return 'gone';
  if (error.status === 403) return 'forbidden';
  if (error.status === 401 && error.code === 'MFA_REQUIRED')
    return 'mfaRequired';
  return 'failed';
}

export const isRetryable = (failure: DeleteFailure) =>
  failure === 'network' || failure === 'failed';

export function applyDeleted(
  client: QueryClient,
  vacancy: Pick<VacancyDetail, 'id'>,
) {
  const key = queryKeys.vacancy(vacancy.id);
  client.removeQueries({ queryKey: key });
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.vacanciesAll() }),
    client.invalidateQueries({ queryKey: queryKeys.candidatesAll() }),
  ]);
}
