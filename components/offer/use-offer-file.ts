'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, apiRequest } from '@/lib/api-client';
import { fetchPdf } from '@/lib/fetch-pdf';
import { openPdfTab } from '@/lib/pdf-tab';
import { queryKeys } from '@/lib/query-keys';
import type { OfferAccess } from './candidate-offer';

export type OfferFileTarget =
  | { readonly kind: 'preview'; readonly signerId?: string | undefined }
  | {
      readonly kind: 'letter';
      readonly id: string;
      readonly versionNo: number;
    };

export function useOfferFile(
  candidateId: string,
  applicationId: string,
  access: OfferAccess,
) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{
    key: string;
    error: unknown;
  } | null>(null);
  const base = `/applications/${encodeURIComponent(applicationId)}/offer`;
  const open = async (target: OfferFileTarget) => {
    if (!access.enabled() || busy) return;
    const capture = access.capture();
    const key = target.kind === 'preview' ? 'preview' : target.id;
    setBusy(key);
    setFailed(null);
    const current = () => {
      if (!capture.isCurrent()) throw new DOMException('', 'AbortError');
    };
    try {
      await (target.kind === 'preview'
        ? openPdfTab(async () => {
            const pdf = await fetchPdf(
              `/api/v1${base}/letter-preview${target.signerId ? `?signerId=${target.signerId}` : ''}`,
            );
            current();
            return pdf;
          }, 'offer-letter-preview.pdf')
        : openPdfTab(async () => {
            const { url } = await apiRequest(
              `${base}/versions/${target.id}/file-url?disposition=inline`,
              {
                schema: async () =>
                  (await import('@/lib/schemas/candidate-file'))
                    .fileUrlResponseSchema,
              },
            );
            current();
            return url;
          }, `offer-${target.versionNo}.pdf`));
    } catch (error) {
      if (!capture.isCurrent()) return;
      setFailed({ key, error });
      if (error instanceof ApiError && [403, 404, 409].includes(error.status))
        client
          .invalidateQueries({
            queryKey: queryKeys.candidateOffer(candidateId, applicationId),
          })
          .catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };
  return { busy, failed, open: (target: OfferFileTarget) => void open(target) };
}
