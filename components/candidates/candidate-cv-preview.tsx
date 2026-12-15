'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { mintCvUrl } from '@/lib/candidate-cv';

export interface CandidateCvPreviewProps {
  fileId: string;
  version: number;
  onClose: () => void;
  onDenied: () => void;
}

export default function CandidateCvPreview({
  fileId,
  version,
  onClose,
  onDenied,
}: CandidateCvPreviewProps) {
  const t = useTranslations('candidates.cv');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<
    { kind: 'loading' } | { kind: 'ready'; url: string } | { kind: 'error' }
  >({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    mintCvUrl(fileId, 'inline', controller.signal).then(
      (minted) => {
        if (!controller.signal.aborted)
          setState({ kind: 'ready', url: minted.url });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error' });
        if (error instanceof ApiError && [403, 404].includes(error.status))
          onDenied();
      },
    );
    return () => controller.abort();
  }, [fileId, attempt, onDenied]);

  return (
    <div
      data-testid="cv-preview"
      className="border-border bg-surface space-y-3 rounded-lg border p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-foreground font-medium">
          {t('previewTitle', { n: version })}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('previewClose')}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      {state.kind === 'loading' && (
        <>
          <p role="status" className="sr-only">
            {t('previewLoading')}
          </p>
          <Skeleton className="h-[60vh] w-full" />
        </>
      )}
      {state.kind === 'error' && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-error-text text-sm">{t('previewError')}</p>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            onClick={() => {
              setState({ kind: 'loading' });
              setAttempt((value) => value + 1);
            }}
          >
            {t('retry')}
          </Button>
        </div>
      )}
      {state.kind === 'ready' && (
        <iframe
          title={t('previewTitle', { n: version })}
          src={state.url}
          referrerPolicy="no-referrer"
          className="border-border h-[60vh] w-full rounded-md border"
        />
      )}
    </div>
  );
}
