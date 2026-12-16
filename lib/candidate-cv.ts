import { ApiError, apiRequest } from '@/lib/api-client';
import { CV_MAX_BYTES, CV_TYPES, cvExtension } from '@/lib/file-content';

const schemas = () => import('@/lib/schemas/candidate-file');

export type CvFailure =
  | 'oneFile'
  | 'typeNotAllowed'
  | 'tooLarge'
  | 'macroEnabled'
  | 'contentMismatch'
  | 'rateLimited'
  | 'forbidden'
  | 'gone'
  | 'unavailable'
  | 'network'
  | 'failed';

export class CvUploadError extends Error {
  constructor(readonly failure: CvFailure) {
    super(failure);
    this.name = 'CvUploadError';
  }
}

export function checkCvFile(file: { name: string; size: number }) {
  if (!cvExtension(file.name)) return 'typeNotAllowed';
  if (file.size > CV_MAX_BYTES) return 'tooLarge';
  return null;
}

export function classifyCvFailure(error: unknown): CvFailure {
  if (error instanceof CvUploadError) return error.failure;
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  const codes = error.fieldErrors.map((item) => item.code);
  if (error.status === 400) {
    if (codes.includes('macro_enabled')) return 'macroEnabled';
    if (codes.includes('too_large')) return 'tooLarge';
    if (codes.includes('type_not_allowed')) return 'typeNotAllowed';
    if (codes.includes('mime_mismatch') || codes.includes('content_mismatch'))
      return 'contentMismatch';
    return 'failed';
  }
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 503) return 'unavailable';
  return 'failed';
}

export async function uploadCv(candidateId: string, file: File) {
  const invalid = checkCvFile(file);
  if (invalid) throw new CvUploadError(invalid);
  const extension = cvExtension(file.name);
  if (!extension) throw new CvUploadError('typeNotAllowed');
  const mime = CV_TYPES[extension].mime;
  const intent = await apiRequest('/files/upload-intents', {
    method: 'POST',
    body: {
      purpose: 'cv',
      entityType: 'candidate',
      entityId: candidateId,
      filename: file.name,
      size: file.size,
      mime,
    },
    schema: async () => (await schemas()).uploadIntentResponseSchema,
  });
  const sent = await fetch(intent.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': intent.contentType },
    body: file,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!sent.ok) throw new CvUploadError('failed');
  return apiRequest(`/files/${intent.fileId}/complete`, {
    method: 'POST',
    schema: async () => (await schemas()).fileCompleteResponseSchema,
  });
}

export const mintCvUrl = (
  fileId: string,
  disposition: 'inline' | 'attachment',
  signal?: AbortSignal,
) =>
  apiRequest(`/files/${fileId}/url?disposition=${disposition}`, {
    schema: async () => (await schemas()).fileUrlResponseSchema,
    ...(signal ? { signal } : {}),
  });
