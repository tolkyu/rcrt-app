'use client';

import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { useFileSize } from '../use-file-meta';
import type { usePdfUpload } from './use-pdf-upload';

export function PdfField({
  upload,
  disabled,
  uploadRef,
}: {
  upload: ReturnType<typeof usePdfUpload>;
  disabled: boolean;
  uploadRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations('applications.polygraph');
  const errors = useTranslations('candidates.cv.errors');
  const common = useTranslations('common');
  const size = useFileSize();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { uploaded, sending, failure } = upload;
  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (input.current) input.current.value = '';
    if (file && !disabled) upload.start(file);
  };
  const message = () => {
    if (!failure) return null;
    if (failure.reason === 'wrongFile') return t('wrongFile');
    if (failure.reason === 'notStarted') return t('notStarted');
    return errors(failure.reason);
  };
  const retry = failure?.file;
  const retryButton = useRef<HTMLButtonElement>(null);
  const wasSending = useRef(false);
  useEffect(() => {
    if (sending) {
      wasSending.current = true;
      return;
    }
    if (!wasSending.current) return;
    wasSending.current = false;
    (retryButton.current ?? uploadRef.current)?.focus();
  }, [sending, uploadRef]);
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2">
      <p id={id} className="text-sm font-medium">
        {t('pdf')}
      </p>
      <div
        data-testid="polygraph-dropzone"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          pick(event.dataTransfer.files);
        }}
        className="border-input flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center"
      >
        <input
          ref={input}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          data-testid="polygraph-file-input"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => pick(event.target.files)}
        />
        {sending ? (
          <>
            <p className="max-w-full text-sm [overflow-wrap:anywhere]">
              {sending.file.name}
            </p>
            <progress
              aria-label={t('pdf')}
              value={sending.percent}
              max={100}
              className="accent-primary h-2 w-full"
            />
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={upload.cancel}
            >
              {common('cancel')}
            </Button>
          </>
        ) : (
          <>
            {uploaded && (
              <div className="max-w-full text-sm [overflow-wrap:anywhere]">
                <p className="font-medium">{t('uploaded')}</p>
                {uploaded.name && uploaded.size !== undefined && (
                  <p>{[uploaded.name, size(uploaded.size)].join(' · ')}</p>
                )}
              </div>
            )}
            <Button
              ref={uploadRef}
              type="button"
              variant="secondary"
              className="min-h-11"
              aria-disabled={disabled || undefined}
              onClick={() => {
                if (!disabled) input.current?.click();
              }}
            >
              <Upload aria-hidden="true" />
              {t(uploaded ? 'replace' : 'upload')}
            </Button>
          </>
        )}
        <span role="status" className="sr-only">
          {!sending && uploaded?.name ? t('uploaded') : ''}
        </span>
      </div>
      {failure && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-error-text text-sm">
            {message()}
          </p>
          {retry && (
            <Button
              ref={retryButton}
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => upload.start(retry)}
            >
              {common('retry')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
