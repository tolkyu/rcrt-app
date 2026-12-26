import { ApiError, apiRequest } from '@/lib/api-client';
import type { SubmitToPositionInput } from '@/lib/schemas/routing-submit';

export const submitToPositionRequest = (
  body: SubmitToPositionInput,
  key: string,
) =>
  apiRequest('/applications/submit-to-position', {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: async () =>
      (await import('@/lib/schemas/application')).applicationSchema,
  });

export const isActiveInGroup = (error: unknown) =>
  error instanceof ApiError && error.code === 'ACTIVE_APPLICATION_IN_GROUP';

export const isPositionGone = (error: unknown) =>
  error instanceof ApiError &&
  error.fieldErrors.some(
    ({ code }) => code === 'invalid_position' || code === 'position_inactive',
  );
