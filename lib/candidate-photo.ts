import { ApiError, apiRequest } from '@/lib/api-client';
import {
  PHOTO_MAX_BYTES,
  PHOTO_TYPES,
  photoFormatOfFilename,
} from '@/lib/photo-content';

const fileSchemas = () => import('@/lib/schemas/candidate-file');
const cardSchemas = () => import('@/lib/schemas/candidate-card');

export type PhotoFailure =
  | 'typeNotAllowed'
  | 'tooLarge'
  | 'contentMismatch'
  | 'imageInvalid'
  | 'stale'
  | 'notSet'
  | 'forbidden'
  | 'gone'
  | 'rateLimited'
  | 'unavailable'
  | 'network'
  | 'failed';

export class PhotoUploadError extends Error {
  constructor(readonly failure: PhotoFailure) {
    super(failure);
    this.name = 'PhotoUploadError';
  }
}

export function checkPhotoFile(file: { name: string; size: number }) {
  if (!photoFormatOfFilename(file.name)) return 'typeNotAllowed';
  if (file.size > PHOTO_MAX_BYTES) return 'tooLarge';
  return null;
}

const FIELD_FAILURES: Readonly<Record<string, PhotoFailure>> = {
  too_large: 'tooLarge',
  type_not_allowed: 'typeNotAllowed',
  mime_mismatch: 'contentMismatch',
  content_mismatch: 'contentMismatch',
  image_invalid: 'imageInvalid',
};

export function classifyPhotoFailure(error: unknown): PhotoFailure {
  if (error instanceof PhotoUploadError) return error.failure;
  if (!(error instanceof ApiError))
    return error instanceof TypeError ? 'network' : 'failed';
  if (error.status === 400)
    return (
      error.fieldErrors
        .map((item) => FIELD_FAILURES[item.code])
        .find((failure) => failure !== undefined) ?? 'failed'
    );
  if (error.code === 'STALE_STATE') return 'stale';
  if (error.code === 'PHOTO_NOT_SET') return 'notSet';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 503) return 'unavailable';
  return 'failed';
}

export async function uploadPhoto(
  candidateId: string,
  expectedVersion: number,
  file: File,
) {
  const invalid = checkPhotoFile(file);
  if (invalid) throw new PhotoUploadError(invalid);
  const format = photoFormatOfFilename(file.name);
  if (!format) throw new PhotoUploadError('typeNotAllowed');
  const intent = await apiRequest('/files/upload-intents', {
    method: 'POST',
    body: {
      purpose: 'photo',
      entityType: 'candidate',
      entityId: candidateId,
      filename: file.name,
      size: file.size,
      mime: PHOTO_TYPES[format].mime,
      expectedVersion,
    },
    schema: async () => (await fileSchemas()).uploadIntentResponseSchema,
  });
  const sent = await fetch(intent.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': intent.contentType },
    body: file,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!sent.ok) throw new PhotoUploadError('failed');
  return apiRequest(`/files/${intent.fileId}/complete`, {
    method: 'POST',
    schema: async () => (await fileSchemas()).fileCompleteResponseSchema,
  });
}

export const removePhoto = (candidateId: string, expectedVersion: number) =>
  apiRequest(
    `/candidates/${encodeURIComponent(candidateId)}/photo?expectedVersion=${expectedVersion}`,
    {
      method: 'DELETE',
      schema: async () => (await cardSchemas()).candidateCardSchema,
    },
  );
