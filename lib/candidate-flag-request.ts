import { ApiError, apiRequest } from '@/lib/api-client';
import type {
  ClearFormerEmployeeInput,
  SetFormerEmployeeInput,
} from '@/lib/schemas/candidate-flag';

export type FormerEmployeeFailure =
  | 'stale'
  | 'alreadySet'
  | 'forbidden'
  | 'gone'
  | 'rateLimited'
  | 'mfaRequired'
  | 'invalid'
  | 'network'
  | 'failed';

export type FormerEmployeeChange =
  | { method: 'PUT'; body: SetFormerEmployeeInput }
  | { method: 'DELETE'; body: ClearFormerEmployeeInput };

export const formerEmployeeRequest = (
  candidateId: string,
  change: FormerEmployeeChange,
) =>
  apiRequest(`/candidates/${encodeURIComponent(candidateId)}/former-employee`, {
    method: change.method,
    body: change.body,
    schema: async () =>
      (await import('@/lib/schemas/candidate-card')).candidateCardSchema,
  });

export function classifyFormerEmployeeFailure(
  error: unknown,
): FormerEmployeeFailure {
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 409) {
    if (error.code === 'STALE_STATE') return 'stale';
    if (error.code === 'FORMER_EMPLOYEE_ALREADY_SET') return 'alreadySet';
  }
  if (error.status === 400) return 'invalid';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 401 && error.code === 'MFA_REQUIRED')
    return 'mfaRequired';
  return 'failed';
}
