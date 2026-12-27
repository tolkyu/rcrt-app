import { ApiError, apiRequest } from '@/lib/api-client';
import type {
  RejectApplicationInput,
  WithdrawApplicationInput,
} from '@/lib/schemas/application';

export type CloseKind = 'reject' | 'withdraw';

export type CloseFailure =
  | 'stale'
  | 'forbidden'
  | 'gone'
  | 'rateLimited'
  | 'mfaRequired'
  | 'invalid'
  | 'keyConflict'
  | 'network'
  | 'failed';

export async function closeApplicationRequest(
  applicationId: string,
  kind: CloseKind,
  body: RejectApplicationInput | WithdrawApplicationInput,
  key: string,
  current: () => boolean,
  afterPolygraphReview = false,
) {
  const { applicationSchema } = await import('@/lib/schemas/application');
  if (!current()) throw new DOMException('Retired operation', 'AbortError');
  return apiRequest(
    `/applications/${encodeURIComponent(applicationId)}/${afterPolygraphReview ? 'polygraph/' : ''}${kind}`,
    {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
      schema: applicationSchema,
    },
  );
}

export function classifyCloseFailure(error: unknown): CloseFailure {
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 409) {
    if (error.code === 'IDEMPOTENCY_KEY_REUSED') return 'keyConflict';
    return 'stale';
  }
  if (error.status === 400) return 'invalid';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 401 && error.code === 'MFA_REQUIRED')
    return 'mfaRequired';
  return 'failed';
}
