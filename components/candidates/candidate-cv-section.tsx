'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Eye, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import { candidateFilesQuery } from '@/lib/queries/candidate-files';
import type { CandidateFiles } from '@/lib/schemas/candidate-file';
import type { useCandidateCardAccess } from './use-candidate-card-access';
import { useFileDownload } from './use-file-download';
import { useFileMeta } from './use-file-meta';

const CandidateCvUpload = lazy(() => import('./candidate-cv-upload'));
const CandidateCvPreview = lazy(() => import('./candidate-cv-preview'));

type Access = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled'
>;
type Version = CandidateFiles['cvVersions'][number];

function ChunkFailed() {
  const t = useTranslations('candidates.cv');
  return (
    <p role="alert" className="text-error-text text-sm">
      {t('errors.failed')}
    </p>
  );
}

function CvRow({
  item,
  current,
  busy,
  onPreview,
  onDownload,
}: {
  item: Version;
  current: boolean;
  busy: boolean;
  onPreview: () => void;
  onDownload: () => void;
}) {
  const t = useTranslations('candidates.cv');
  const meta = useFileMeta();
  return (
    <li
      data-testid="cv-version"
      className="border-border flex min-w-0 flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-foreground text-sm font-medium">
            {t('version', { n: item.version })}
          </span>
          {current && <Badge tone="brand">{t('current')}</Badge>}
        </div>
        <p
          data-testid="cv-filename"
          className="text-foreground text-sm [overflow-wrap:anywhere]"
        >
          {item.filename}
        </p>
        <p className="text-muted-foreground text-xs">{meta(item)}</p>
        {!item.previewable && (
          <p className="text-warning-text flex items-start gap-1.5 text-xs">
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0"
            />
            {t('unscanned')}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {item.previewable && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={busy}
            aria-label={t('previewLabel', { n: item.version })}
            onClick={onPreview}
          >
            <Eye aria-hidden="true" />
            {t('preview')}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={busy}
          aria-label={t('downloadLabel', { n: item.version })}
          onClick={onDownload}
        >
          <Download aria-hidden="true" />
          {t('download')}
        </Button>
      </div>
    </li>
  );
}

export function CandidateCvSection({
  candidateId,
  access,
}: {
  candidateId: string;
  access: Access;
}) {
  const t = useTranslations('candidates.cv');
  const closed = access.state.kind === 'unavailable';
  const files = useQuery({
    ...candidateFilesQuery(candidateId),
    enabled: access.enabled,
    subscribed: !closed,
  });
  const [previewing, setPreviewing] = useState<Version | null>(null);
  const { busyId, failed, clearFailure, download, recheck } = useFileDownload(
    candidateId,
    access.enabled,
  );
  if (closed) return null;

  const data = access.state.kind === 'readable' ? files.data : undefined;

  return (
    <section
      data-testid="cv-section"
      aria-labelledby="cv-title"
      className="min-w-0 space-y-3"
    >
      <h2 id="cv-title" className="text-foreground text-lg font-semibold">
        {t('title')}
      </h2>
      {!data && files.isError && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-error-text text-sm">{t('loadError')}</p>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={files.isFetching}
            onClick={() => {
              if (access.enabled()) void files.refetch();
            }}
          >
            {t('retry')}
          </Button>
        </div>
      )}
      {!data && !files.isError && (
        <div className="skeleton-delayed space-y-3">
          <p role="status" className="sr-only">
            {t('loading')}
          </p>
          <Skeleton className="h-16 w-full" />
        </div>
      )}
      {data && (
        <>
          {data.canUpload && (
            <LoadBoundary fallback={<ChunkFailed />}>
              <Suspense fallback={<Skeleton className="h-28 w-full" />}>
                <CandidateCvUpload
                  purpose="cv"
                  candidateId={candidateId}
                  enabled={access.enabled}
                />
              </Suspense>
            </LoadBoundary>
          )}
          {data.cvVersions.length === 0 ? (
            <p data-testid="cv-empty" className="text-muted-foreground text-sm">
              {t('empty')}
            </p>
          ) : (
            <ul className="divide-border divide-y">
              {data.cvVersions.map((item, index) => (
                <CvRow
                  key={item.fileId}
                  item={item}
                  current={index === 0}
                  busy={busyId !== null}
                  onPreview={() => {
                    if (!access.enabled()) return;
                    clearFailure();
                    setPreviewing(item);
                  }}
                  onDownload={() => void download(item.fileId)}
                />
              ))}
            </ul>
          )}
          {failed && (
            <p role="alert" className="text-error-text text-sm">
              {t('downloadError')}
            </p>
          )}
          {previewing && (
            <LoadBoundary
              fallback={<ChunkFailed />}
              onError={() => setPreviewing(null)}
            >
              <Suspense fallback={<Skeleton className="h-[60vh] w-full" />}>
                <CandidateCvPreview
                  key={previewing.fileId}
                  fileId={previewing.fileId}
                  title={t('previewTitle', { n: previewing.version })}
                  openLabel={t('previewOpenLabel', { n: previewing.version })}
                  onClose={() => setPreviewing(null)}
                  onDenied={recheck}
                />
              </Suspense>
            </LoadBoundary>
          )}
        </>
      )}
    </section>
  );
}
