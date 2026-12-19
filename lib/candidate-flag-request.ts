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

export const formerEmployeeRequest = async (
  candidateId: string,
  change: FormerEmployeeChange,
  current: () => boolean = () => true,
) => {
  const { candidateCardSchema } = await import('@/lib/schemas/candidate-card');
  if (!current()) throw new DOMException('Retired operation', 'AbortError');
  return apiRequest(
    `/candidates/${encodeURIComponent(candidateId)}/former-employee`,
    {
      method: change.method,
      body: change.body,
      schema: candidateCardSchema,
    },
  );
};

export function classifyFormerEmployeeFailure(
  error: unknown,
): FormerEmployeeFailure {
  if (error instanceof DOMException && error.name === 'AbortError') throw error;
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
