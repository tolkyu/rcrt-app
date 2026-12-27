import { apiRequest } from '@/lib/api-client';

const schemas = () => import('@/lib/schemas/candidate-file');

export class UploadTransferError extends Error {
  constructor() {
    super('upload_transfer_failed');
    this.name = 'UploadTransferError';
  }
}

export type SendFile = (
  url: string,
  contentType: string,
  file: File,
  signal?: AbortSignal,
) => Promise<void>;

export const putFile: SendFile = async (url, contentType, file, signal) => {
  const sent = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    ...(signal ? { signal } : {}),
  });
  if (!sent.ok) throw new UploadTransferError();
};

export async function uploadSignedFile(
  body: Readonly<Record<string, unknown>>,
  file: File,
  {
    send = putFile,
    signal,
  }: { send?: SendFile; signal?: AbortSignal | undefined } = {},
) {
  const intent = await apiRequest('/files/upload-intents', {
    method: 'POST',
    body,
    schema: async () => (await schemas()).uploadIntentResponseSchema,
    ...(signal ? { signal } : {}),
  });
  await send(intent.uploadUrl, intent.contentType, file, signal);
  return apiRequest(`/files/${intent.fileId}/complete`, {
    method: 'POST',
    schema: async () => (await schemas()).fileCompleteResponseSchema,
    ...(signal ? { signal } : {}),
  });
}
