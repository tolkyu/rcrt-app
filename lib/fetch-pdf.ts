import { ApiError } from './api-client';

export async function fetchPdf(path: string): Promise<Blob> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { Accept: 'application/pdf' },
  });
  if (response.ok) return response.blob();
  const problem = (await response.json().catch(() => null)) as {
    code?: unknown;
  } | null;
  throw new ApiError(
    response.status,
    typeof problem?.code === 'string' ? problem.code : 'INTERNAL',
  );
}
