import { ApiError, apiRequest } from '@/lib/api-client';
import { isPage } from '@/lib/denial-log';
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
  | 'targetGone'
  | 'inGroup'
  | 'tooMany'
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
    if (error.code === 'VACANCY_NOT_OPEN') return 'targetGone';
    if (error.code === 'ACTIVE_APPLICATION_IN_GROUP') return 'inGroup';
    if (error.code === 'VACANCY_DELETE_TOO_MANY') return 'tooMany';
    if (error.code === 'IDEMPOTENCY_KEY_REUSED') return 'keyConflict';
  }
  if (error.status === 400)
    return error.fieldErrors.some(
      ({ code }) => code === 'unknown_vacancy' || code === 'invalid_target',
    )
      ? 'targetGone'
      : 'invalid';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 404) return 'gone';
  if (error.status === 403) return 'forbidden';
  if (error.status === 401 && error.code === 'MFA_REQUIRED')
    return 'mfaRequired';
  return 'failed';
}

export const isRetryable = (failure: DeleteFailure) =>
  failure === 'network' || failure === 'failed';

export async function applyDeleted(
  client: QueryClient,
  vacancy: Pick<VacancyDetail, 'id'>,
) {
  await client.cancelQueries({ queryKey: queryKeys.vacanciesAll() });
  client.setQueriesData({ queryKey: queryKeys.vacanciesAll() }, (data) =>
    isPage(data) && data.items.some((row) => row.id === vacancy.id)
      ? { ...data, items: data.items.filter((row) => row.id !== vacancy.id) }
      : data,
  );
  client.removeQueries({ queryKey: queryKeys.vacancy(vacancy.id) });
  await Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.vacanciesAll() }),
    client.invalidateQueries({ queryKey: queryKeys.candidatesAll() }),
    client.invalidateQueries({ queryKey: queryKeys.vacancyAll() }),
    client.invalidateQueries({ queryKey: queryKeys.candidateAll() }),
    client.invalidateQueries({ queryKey: queryKeys.applicationsAll() }),
    client.invalidateQueries({ queryKey: queryKeys.tasksMe() }),
    client.invalidateQueries({ queryKey: queryKeys.bonusRequestsAll() }),
  ]);
}
