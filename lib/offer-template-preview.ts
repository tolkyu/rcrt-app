import { ApiError } from './api-client';

const PREVIEW_PATH = '/api/v1/settings/offer-template/preview';
const URL_LIFETIME_MS = 60_000;

async function fetchPreview(): Promise<Blob> {
  const response = await fetch(PREVIEW_PATH, {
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

export async function openOfferTemplatePreview(): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const url = URL.createObjectURL(await fetchPreview());
    if (tab) tab.location.replace(url);
    else {
      const link = document.createElement('a');
      link.href = url;
      link.download = 'offer-template-preview.pdf';
      link.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
  } catch (error) {
    tab?.close();
    throw error;
  }
}
