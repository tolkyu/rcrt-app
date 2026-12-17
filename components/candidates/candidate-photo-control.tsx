'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Camera, LoaderCircle, Trash2, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, type ComponentProps } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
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
import { useMobile } from '@/lib/use-mobile';
import { cn } from '@/lib/utils';

const ACCEPT = Object.values(PHOTO_TYPES)
  .flatMap(({ extensions }) => extensions.map((extension) => `.${extension}`))
  .join(',');
const sheetItemClass =
  'hover:bg-surface-muted active:bg-surface-muted flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base font-medium [&_svg]:size-5';
const OUTDATED: readonly PhotoFailure[] = [
  'stale',
  'notSet',
  'forbidden',
  'gone',
];

function PhotoTrigger({
  label,
  pending,
  ...props
}: ComponentProps<'button'> & { label: string; pending: boolean }) {
  const Icon = pending ? LoaderCircle : Camera;
  return (
    <button
      type="button"
      {...props}
      disabled={pending}
      aria-label={label}
      className="group focus-visible:ring-ring absolute inset-0 cursor-pointer rounded-full outline-none focus-visible:ring-2 disabled:cursor-default"
    >
      <span className="border-border bg-surface group-hover:bg-surface-muted absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full border">
        <Icon
          aria-hidden="true"
          className={cn('size-4', pending && 'animate-spin')}
        />
      </span>
    </button>
  );
}

export default function CandidatePhotoControl({
  card,
  enabled,
}: {
  card: CandidateCard;
  enabled: () => boolean;
}) {
  const t = useTranslations('candidates.photo');
  const common = useTranslations('common');
  const mobile = useMobile();
  const trigger = useRef<HTMLButtonElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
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
      {mobile ? (
        <>
          <PhotoTrigger
            ref={trigger}
            label={t('menu')}
            pending={pending}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
          />
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent
              side="bottom"
              closeLabel={common('close')}
              aria-describedby={undefined}
            >
              <div className="bg-border mx-auto mt-2 h-1 w-10 shrink-0 rounded-full" />
              <SheetTitle className="text-foreground px-5 pt-1 pr-14 text-base font-semibold">
                {t('menu')}
              </SheetTitle>
              <div className="flex flex-col gap-1 px-3 pb-2">
                <button
                  type="button"
                  className={cn(sheetItemClass, 'text-foreground')}
                  onClick={() => {
                    setSheetOpen(false);
                    input.current?.click();
                  }}
                >
                  <Upload aria-hidden="true" />
                  {label}
                </button>
                {card.photoFileId && (
                  <button
                    type="button"
                    className={cn(
                      sheetItemClass,
                      'text-error-text hover:bg-destructive-subtle active:bg-destructive-subtle',
                    )}
                    onClick={() => {
                      setSheetOpen(false);
                      setConfirming(true);
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                    {t('remove')}
                  </button>
                )}
                <p className="text-muted-foreground px-3 py-1.5 text-xs">
                  {t('rules')}
                </p>
              </div>
            </SheetContent>
          </Sheet>
        </>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <PhotoTrigger ref={trigger} label={t('menu')} pending={pending} />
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
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('removeTitle')}
        tone="destructive"
        confirmLabel={t('removeConfirm')}
        pending={pending}
        onConfirm={() => void remove()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}
      />
      <p role="status" className="sr-only">
        {pending ? t('pending') : ''}
      </p>
    </>
  );
}
