import { fetchPdf } from './fetch-pdf';
import { openPdfTab } from './pdf-tab';

export const openOfferTemplatePreview = (): Promise<void> =>
  openPdfTab(
    () => fetchPdf('/api/v1/settings/offer-template/preview'),
    'offer-template-preview.pdf',
  );
