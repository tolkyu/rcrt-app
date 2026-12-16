'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Camera, LoaderCircle, Trash2, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import {
  classifyPhotoFailure,
  removePhoto,
  uploadPhoto,
  type PhotoFailure,
} from '@/lib/candidate-photo';
import { PHOTO_TYPES } from '@/lib/photo-content';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { toast } from '@/lib/toast';

const ACCEPT = Object.values(PHOTO_TYPES)
  .flatMap(({ extensions }) => extensions.map((extension) => `.${extension}`))
  .join(',');
const OUTDATED: readonly PhotoFailure[] = [
  'stale',
  'notSet',
  'forbidden',
  'gone',
];

export default function CandidatePhotoControl({
  card,
  enabled,
}: {
  card: CandidateCard;
  enabled: () => boolean;
}) {
  const t = useTranslations('candidates.photo');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const key = queryKeys.candidate(card.id);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: key }).catch(() => undefined);

  const run = async (change: () => Promise<'saved' | 'removed'>) => {
    if (!enabled() || !tryLock()) return;
    setPending(true);
    try {
      const done = await change();
      if (mountedRef.current) toast.success(t(done));
    } catch (error) {
      const failure = classifyPhotoFailure(error);
      if (OUTDATED.includes(failure)) await refresh();
      if (mountedRef.current) toast.error(t(`errors.${failure}`));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setPending(false);
    }
  };

  const upload = (file: File) =>
    run(async () => {
      await uploadPhoto(card.id, card.version, file);
      await refresh();
      return 'saved';
    });

  const remove = async () => {
    await run(async () => {
      const next = await removePhoto(card.id, card.version);
      queryClient.setQueryData(candidateCardQuery(card.id).queryKey, next);
      await refresh();
      return 'removed';
    });
    if (mountedRef.current) setConfirming(false);
  };

  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (input.current) input.current.value = '';
    if (file) void upload(file);
  };

  const label = card.photoFileId ? t('replace') : t('add');
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="hidden"
        data-testid="photo-file-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => pick(event.target.files)}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={pending}
            aria-label={t('menu')}
            className="group absolute -right-2 -bottom-2 rounded-full hover:bg-transparent disabled:bg-transparent pointer-coarse:-right-3.5 pointer-coarse:-bottom-3.5"
          >
            <span className="border-border bg-surface group-hover:bg-surface-muted flex size-7 items-center justify-center rounded-full border">
              {pending ? (
                <LoaderCircle aria-hidden="true" className="animate-spin" />
              ) : (
                <Camera aria-hidden="true" />
              )}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => input.current?.click()}>
            <Upload aria-hidden="true" />
            {label}
          </DropdownMenuItem>
          {card.photoFileId && (
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setConfirming(true)}
            >
              <Trash2 aria-hidden="true" />
              {t('remove')}
            </DropdownMenuItem>
          )}
          <p className="text-muted-foreground px-2 py-1.5 text-xs">
            {t('rules')}
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('removeTitle')}
        tone="destructive"
        confirmLabel={t('removeConfirm')}
        pending={pending}
        onConfirm={() => void remove()}
      />
      <p role="status" className="sr-only">
        {pending ? t('pending') : ''}
      </p>
    </>
  );
}
