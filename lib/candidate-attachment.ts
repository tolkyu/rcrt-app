import { ApiError, apiRequest } from '@/lib/api-client';

export type AttachmentRemoveFailure =
  | 'alreadyRemoved'
  | 'forbidden'
  | 'gone'
  | 'mfa'
  | 'rateLimited'
  | 'network'
  | 'failed';

export function classifyAttachmentRemoveFailure(
  error: unknown,
): AttachmentRemoveFailure {
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 401 && error.code === 'MFA_REQUIRED') return 'mfa';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 409 && error.code === 'FILE_ALREADY_REMOVED')
    return 'alreadyRemoved';
  if (error.status === 429) return 'rateLimited';
  return 'failed';
}

export const removeAttachmentRequest = (candidateId: string, fileId: string) =>
  apiRequest(`/candidates/${encodeURIComponent(candidateId)}/files/${fileId}`, {
    method: 'DELETE',
    schema: async () =>
      (await import('@/lib/schemas/candidate-file')).candidateFilesSchema,
  });
