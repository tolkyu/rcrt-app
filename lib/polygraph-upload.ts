import { ApiError, apiRequest } from '@/lib/api-client';
import {
  POLYGRAPH_FILE_MAX_BYTES,
  POLYGRAPH_FILE_MIME,
  POLYGRAPH_FILE_NAME,
} from '@/lib/polygraph-options';
import {
  type SendFile,
  uploadSignedFile,
  UploadTransferError,
} from '@/lib/signed-upload';

export type PolygraphUploadFailure =
  | 'wrongFile'
  | 'notStarted'
  | 'stale'
  | 'rateLimited'
  | 'unavailable'
  | 'network'
  | 'failed';

export const isPolygraphPdf = (file: { name: string; size: number }) =>
  /\.pdf$/i.test(file.name) &&
  file.size > 0 &&
  file.size <= POLYGRAPH_FILE_MAX_BYTES;

const WRONG_FILE_CODES = [
  'type_not_allowed',
  'mime_mismatch',
  'too_large',
  'content_mismatch',
];

export function classifyPolygraphUpload(
  error: unknown,
): PolygraphUploadFailure {
  if (error instanceof TypeError) return 'network';
  if (error instanceof UploadTransferError || !(error instanceof ApiError))
    return 'failed';
  if (
    error.status === 400 &&
    error.fieldErrors.some(({ code }) => WRONG_FILE_CODES.includes(code))
  )
    return 'wrongFile';
  if (error.code === 'POLYGRAPH_NOT_STARTED') return 'notStarted';
  if (
    error.status === 403 ||
    error.status === 404 ||
    error.code === 'STALE_STATE' ||
    error.code === 'INVALID_TRANSITION'
  )
    return 'stale';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 503) return 'unavailable';
  return 'failed';
}

const sendWithProgress =
  (onProgress: (percent: number) => void): SendFile =>
  (url, contentType, file, signal) =>
    new Promise((resolve, reject) => {
      const aborted = () => new DOMException('Upload aborted', 'AbortError');
      if (signal?.aborted) return reject(aborted());
      const request = new XMLHttpRequest();
      const abort = () => request.abort();
      const settle = (finish: () => void) => {
        signal?.removeEventListener('abort', abort);
        finish();
      };
      request.open('PUT', url);
      request.setRequestHeader('Content-Type', contentType);
      request.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0)
          onProgress(Math.round((event.loaded / event.total) * 100));
      };
      request.onload = () =>
        settle(() =>
          request.status >= 200 && request.status < 300
            ? resolve()
            : reject(new UploadTransferError()),
        );
      request.onerror = () =>
        settle(() => reject(new TypeError('upload_network')));
      request.onabort = () => settle(() => reject(aborted()));
      signal?.addEventListener('abort', abort, { once: true });
      request.send(file);
    });

export async function uploadPolygraphPdf(
  applicationId: string,
  file: File,
  {
    signal,
    onProgress,
  }: { signal: AbortSignal; onProgress: (percent: number) => void },
) {
  const { fileId } = await uploadSignedFile(
    {
      purpose: 'polygraph',
      entityType: 'application',
      entityId: applicationId,
      filename: POLYGRAPH_FILE_NAME,
      size: file.size,
      mime: POLYGRAPH_FILE_MIME,
    },
    file,
    { send: sendWithProgress(onProgress), signal },
  );
  return fileId;
}

export const mintPolygraphFileUrl = (
  applicationId: string,
  resultId: string,
  disposition: 'inline' | 'attachment',
) =>
  apiRequest(
    `/applications/${encodeURIComponent(applicationId)}/polygraph/results/${encodeURIComponent(resultId)}/file-url?disposition=${disposition}`,
    {
      schema: async () =>
        (await import('@/lib/schemas/candidate-file')).fileUrlResponseSchema,
    },
  );
