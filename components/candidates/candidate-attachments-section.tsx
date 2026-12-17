'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Eye, Trash2, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useRef, useState } from 'react';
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
const RemoveAttachmentDialog = lazy(() => import('./remove-attachment-dialog'));

type Access = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled'
>;
type Attachment = CandidateFiles['attachments'][number];

function ChunkFailed() {
  const t = useTranslations('candidates.cv');
  return (
    <p role="alert" className="text-error-text text-sm">
      {t('errors.failed')}
    </p>
  );
}

function AttachmentRow({
  item,
  busy,
  onPreview,
  onDownload,
  onRemove,
}: {
  item: Attachment;
  busy: boolean;
  onPreview: () => void;
  onDownload: () => void;
  onRemove: (trigger: HTMLButtonElement) => void;
}) {
  const t = useTranslations('candidates.files');
  const cv = useTranslations('candidates.cv');
  const meta = useFileMeta();
  return (
    <li
      data-testid="attachment"
      className="border-border flex min-w-0 flex-col gap-3 py-3"
    >
      <div className="min-w-0 space-y-1">
        <p className="text-foreground text-sm font-medium [overflow-wrap:anywhere]">
          {item.filename}
        </p>
        <p className="text-muted-foreground text-xs">{meta(item)}</p>
        {!item.previewable && (
          <p className="text-warning-text flex items-start gap-1.5 text-xs">
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0"
            />
            {cv('unscanned')}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {item.previewable && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={busy}
            aria-label={t('previewLabel', { name: item.filename })}
            onClick={onPreview}
          >
            <Eye aria-hidden="true" />
            {cv('preview')}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={busy}
          aria-label={t('downloadLabel', { name: item.filename })}
          onClick={onDownload}
        >
          <Download aria-hidden="true" />
          {cv('download')}
        </Button>
        {item.canRemove && (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            aria-label={t('removeLabel', { name: item.filename })}
            onClick={(event) => onRemove(event.currentTarget)}
          >
            <Trash2 aria-hidden="true" />
            {t('remove')}
          </Button>
        )}
      </div>
    </li>
  );
}

export default function CandidateAttachmentsSection({
  candidateId,
  access,
}: {
  candidateId: string;
  access: Access;
}) {
  const t = useTranslations('candidates.files');
  const cv = useTranslations('candidates.cv');
  const closed = access.state.kind === 'unavailable';
  const files = useQuery({
    ...candidateFilesQuery(candidateId),
    enabled: access.enabled,
    subscribed: !closed,
  });
  const [previewing, setPreviewing] = useState<Attachment | null>(null);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { busyId, failed, clearFailure, download, recheck } = useFileDownload(
    candidateId,
    access.enabled,
  );
  if (closed) return null;

  const data = access.state.kind === 'readable' ? files.data : undefined;

  return (
    <section
      data-testid="attachments-section"
      aria-labelledby="attachments-title"
      className="min-w-0 space-y-3"
    >
      <h2
        id="attachments-title"
        ref={heading}
        tabIndex={-1}
        className="text-foreground text-lg font-semibold"
      >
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
            {cv('retry')}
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
                  purpose="attachment"
                  candidateId={candidateId}
                  enabled={access.enabled}
                />
              </Suspense>
            </LoadBoundary>
          )}
          {data.attachments.length === 0 ? (
            <p
              data-testid="attachments-empty"
              className="text-muted-foreground text-sm"
            >
              {t('empty')}
            </p>
          ) : (
            <ul className="divide-border divide-y">
              {data.attachments.map((item) => (
                <AttachmentRow
                  key={item.fileId}
                  item={item}
                  busy={busyId !== null}
                  onPreview={() => {
                    if (!access.enabled()) return;
                    clearFailure();
                    setPreviewing(item);
                  }}
                  onDownload={() => void download(item.fileId)}
                  onRemove={(button) => {
                    if (!access.enabled()) return;
                    trigger.current = button;
                    setRemoving(item);
                  }}
                />
              ))}
            </ul>
          )}
          {failed && (
            <p role="alert" className="text-error-text text-sm">
              {cv('downloadError')}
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
                  title={t('previewTitle', { name: previewing.filename })}
                  openLabel={t('previewOpenLabel', {
                    name: previewing.filename,
                  })}
                  onClose={() => setPreviewing(null)}
                  onDenied={recheck}
                />
              </Suspense>
            </LoadBoundary>
          )}
          {removing && (
            <LoadBoundary
              fallback={<ChunkFailed />}
              onError={() => setRemoving(null)}
            >
              <Suspense fallback={null}>
                <RemoveAttachmentDialog
                  candidateId={candidateId}
                  file={removing}
                  onClose={() => setRemoving(null)}
                  onRemoved={() => {
                    trigger.current = null;
                    setPreviewing((open) =>
                      open?.fileId === removing.fileId ? null : open,
                    );
                    setRemoving(null);
                  }}
                  onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    const target = trigger.current?.isConnected
                      ? trigger.current
                      : heading.current;
                    target?.focus();
                  }}
                />
              </Suspense>
            </LoadBoundary>
          )}
        </>
      )}
    </section>
  );
}
