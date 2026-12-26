import { ApiError, apiRequest, isSessionLoss } from '@/lib/api-client';
import { warningsOfError } from '@/lib/routing-warning-errors';
import type { RoutingWarning } from '@/lib/routing-warnings';

export type AddFailure =
  | 'inGroup'
  | 'notOpen'
  | 'ownerRequired'
  | 'ownerNotEligible'
  | 'ownerNotAllowed'
  | 'mismatch'
  | 'rateLimited'
  | 'warning'
  | 'forbidden'
  | 'gone'
  | 'network'
  | 'failed';

export const addToVacancyRequest = (
  vacancyId: string,
  candidateId: string,
  key: string,
  ownerId?: string,
  acknowledged?: readonly RoutingWarning[],
) =>
  apiRequest('/applications', {
    method: 'POST',
    body: {
      candidateId,
      vacancyId,
      ...(ownerId ? { ownerId } : {}),
      acknowledged: acknowledged ?? [],
    },
    headers: { 'Idempotency-Key': key },
    schema: async () =>
      (await import('@/lib/schemas/application')).applicationSchema,
  });

export function classifyAddFailure(error: unknown): AddFailure {
  if (!(error instanceof ApiError)) return 'network';
  if (isSessionLoss(error)) return 'failed';
  if (error.status === 409) {
    if (warningsOfError(error)) return 'warning';
    if (error.code === 'ACTIVE_APPLICATION_IN_GROUP') return 'inGroup';
    if (error.code === 'VACANCY_NOT_OPEN') return 'notOpen';
    if (error.code === 'CANDIDATE_VERTICAL_MISMATCH') return 'mismatch';
    return 'failed';
  }
  if (error.status === 400) {
    if (error.code === 'OWNER_NOT_ELIGIBLE') return 'ownerNotEligible';
    const owner = error.fieldErrors.find(({ path }) => path === 'body.ownerId');
    if (owner?.code === 'required') return 'ownerRequired';
    if (owner?.code === 'not_allowed') return 'ownerNotAllowed';
  }
  if (error.status === 429) return 'rateLimited';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  return 'failed';
}

export const plainAddFailure = (failure: AddFailure) =>
  failure === 'network' ||
  failure === 'rateLimited' ||
  failure === 'forbidden' ||
  failure === 'ownerNotAllowed'
    ? failure
    : failure === 'gone'
      ? 'forbidden'
      : 'failed';
