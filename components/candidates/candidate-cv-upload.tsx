'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import {
  classifyCvFailure,
  CvUploadError,
  uploadCandidateFile,
  type CvFailure,
  type FilePurpose,
} from '@/lib/candidate-cv';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const VARIANTS = {
  cv: {
    accept: '.pdf,.doc,.docx',
    upload: 'cv.upload',
    rules: 'cv.rules',
    uploaded: 'cv.uploaded',
    forbidden: 'cv.errors.forbidden',
  },
  attachment: {
    accept: '.pdf,.doc,.docx,.png,.jpg,.jpeg',
    upload: 'files.upload',
    rules: 'files.rules',
    uploaded: 'files.uploaded',
    forbidden: 'files.forbidden',
  },
} as const;

export interface CandidateCvUploadProps {
  purpose: FilePurpose;
  candidateId: string;
  enabled: () => boolean;
}

export default function CandidateCvUpload({
  purpose,
  candidateId,
  enabled,
}: CandidateCvUploadProps) {
  const t = useTranslations('candidates');
  const variant = VARIANTS[purpose];
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [pending, setPending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [failure, setFailure] = useState<CvFailure | null>(null);

  const message = (value: CvFailure) => {
    if (value === 'tooLarge') return t('files.tooLarge');
    if (value === 'attachmentLimit') return t('files.limit');
    if (value === 'typeNotAllowed') return t('files.typeNotAllowed');
    if (value === 'forbidden') return t(variant.forbidden);
    return t(`cv.errors.${value}`);
  };

  const settle = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const refreshReads = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.candidateFiles(candidateId),
      }),
      queryClient.invalidateQueries({
        queryKey: [...queryKeys.candidate(candidateId), 'history'],
      }),
    ]).catch(() => undefined);

  const run = async (file: File) => {
    try {
      await uploadCandidateFile(purpose, candidateId, file);
    } catch (error) {
      const next = classifyCvFailure(error);
      if (next === 'forbidden' || next === 'gone') void refreshReads();
      if (mountedRef.current) setFailure(next);
      settle();
      return;
    }
    await refreshReads();
    if (mountedRef.current) toast.success(t(variant.uploaded));
    settle();
  };

  const accept = (files: FileList | null) => {
    const picked = files ? Array.from(files) : [];
    if (input.current) input.current.value = '';
    if (!enabled() || !tryLock()) return;
    setFailure(null);
    const only = picked.length === 1 ? picked[0] : undefined;
    if (!only) {
      setFailure('oneFile');
      busyRef.current = false;
      return;
    }
    setPending(true);
    run(only).catch((error: unknown) => {
      if (mountedRef.current)
        setFailure(
          error instanceof CvUploadError
            ? error.failure
            : classifyCvFailure(error),
        );
      settle();
    });
  };

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!pending) accept(event.dataTransfer.files);
  };

  return (
    <div
      data-testid={`${purpose}-dropzone`}
      onDragOver={(event) => event.preventDefault()}
      onDragEnter={(event) => {
        event.preventDefault();
        if (!pending) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDragging(false);
      }}
      onDrop={drop}
      className={cn(
        'flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-4 text-center transition-colors',
        dragging ? 'border-brand bg-primary-subtle' : 'border-input',
      )}
    >
      <input
        ref={input}
        type="file"
        accept={variant.accept}
        className="hidden"
        data-testid={`${purpose}-file-input`}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => accept(event.target.files)}
      />
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        disabled={pending}
        aria-describedby={failure ? errorId : undefined}
        onClick={() => {
          if (enabled()) input.current?.click();
        }}
      >
        <Upload aria-hidden="true" />
        {pending ? t('cv.uploading') : t(variant.upload)}
      </Button>
      <p className="text-muted-foreground text-sm">
        {dragging ? t('cv.dropActive') : t('cv.dropHint')}
      </p>
      <p className="text-muted-foreground text-xs">{t(variant.rules)}</p>
      <p role="status" className="sr-only">
        {pending ? t('cv.uploading') : ''}
      </p>
      {failure && (
        <p id={errorId} role="alert" className="text-error-text text-sm">
          {message(failure)}
        </p>
      )}
    </div>
  );
}
