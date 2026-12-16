'use client';

import { ExternalLink, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { mintCvUrl } from '@/lib/candidate-cv';

const LINK_LIFETIME_MS = 55_000;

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
    | { kind: 'loading' }
    | { kind: 'ready'; url: string; staleAt: number }
    | { kind: 'error' }
  >({ kind: 'loading' });
  const inline = navigator.pdfViewerEnabled !== false;
  const remint = () => {
    setState({ kind: 'loading' });
    setAttempt((value) => value + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    mintCvUrl(fileId, 'inline', controller.signal).then(
      (minted) => {
        if (!controller.signal.aborted)
          setState({
            kind: 'ready',
            url: minted.url,
            staleAt: Date.now() + LINK_LIFETIME_MS,
          });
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
          <Skeleton className={inline ? 'h-[60vh] w-full' : 'h-24 w-full'} />
        </>
      )}
      {state.kind === 'error' && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-error-text text-sm">{t('previewError')}</p>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            onClick={remint}
          >
            {t('retry')}
          </Button>
        </div>
      )}
      {state.kind === 'ready' && !inline && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground text-sm">
            {t('previewUnsupported')}
          </p>
          <Button asChild className="min-h-11">
            <a
              href={state.url}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              aria-label={t('previewOpenLabel', { n: version })}
              onClick={(event) => {
                if (Date.now() < state.staleAt) return;
                event.preventDefault();
                remint();
              }}
            >
              <ExternalLink aria-hidden="true" />
              {t('previewOpen')}
            </a>
          </Button>
        </div>
      )}
      {state.kind === 'ready' && inline && (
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
