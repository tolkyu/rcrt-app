import { apiRequest } from '@/lib/api-client';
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
