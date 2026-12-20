import { ApiError, apiRequest } from '@/lib/api-client';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  attachmentExtension,
  CV_MAX_BYTES,
  cvExtension,
} from '@/lib/file-content';

export type FilePurpose = 'cv' | 'attachment';

const RULES = {
  cv: { extensionOf: cvExtension, maxBytes: CV_MAX_BYTES },
  attachment: {
    extensionOf: attachmentExtension,
    maxBytes: ATTACHMENT_MAX_BYTES,
  },
} as const;

const schemas = () => import('@/lib/schemas/candidate-file');

export type CvFailure =
  | 'oneFile'
  | 'typeNotAllowed'
  | 'tooLarge'
  | 'attachmentLimit'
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

export function checkCandidateFile(
  purpose: FilePurpose,
  file: { name: string; size: number },
) {
  const { extensionOf, maxBytes } = RULES[purpose];
  if (!extensionOf(file.name)) return 'typeNotAllowed';
  if (file.size > maxBytes) return 'tooLarge';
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
    if (codes.includes('attachment_limit')) return 'attachmentLimit';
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

export async function uploadCandidateFile(
  purpose: FilePurpose,
  candidateId: string,
  file: File,
) {
  const invalid = checkCandidateFile(purpose, file);
  if (invalid) throw new CvUploadError(invalid);
  const extension = RULES[purpose].extensionOf(file.name);
  if (!extension) throw new CvUploadError('typeNotAllowed');
  const mime = ATTACHMENT_TYPES[extension].mime;
  const intent = await apiRequest('/files/upload-intents', {
    method: 'POST',
    body: {
      purpose,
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
