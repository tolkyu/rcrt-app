'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

const overlayClass = 'z-dialog fixed inset-0 bg-black/40 dark:bg-black/60';
const panelClass =
  'border-border bg-surface z-dialog fixed inset-x-0 top-0 rounded-b-xl border-b p-4 pt-[max(1rem,env(safe-area-inset-top))] shadow-lg md:inset-x-auto md:top-[12vh] md:left-1/2 md:w-[min(28rem,calc(100vw-2rem))] md:-translate-x-1/2 md:rounded-xl md:border';

function SearchStateDialog({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('shell.search');
  const tCommon = useTranslations('common');
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={overlayClass} />
        <DialogPrimitive.Content
          data-slot="search-state-dialog"
          aria-modal="true"
          aria-describedby={undefined}
          className={`${panelClass} flex flex-col gap-3 text-sm`}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <DialogPrimitive.Title className="sr-only">
            {t('title')}
          </DialogPrimitive.Title>
          {children}
          <DialogPrimitive.Close asChild>
            <Button variant="outline" className="self-end">
              {tCommon('close')}
            </Button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function SearchLoading({ onClose }: { onClose: () => void }) {
  const t = useTranslations('shell.search');
  return (
    <SearchStateDialog onClose={onClose}>
      <div
        role="status"
        className="text-muted-foreground flex items-center gap-2"
      >
        <Loader2
          className="size-4 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        {t('loading')}
      </div>
    </SearchStateDialog>
  );
}

export function SearchLoadFailed({
  onClose,
  onReload,
}: {
  onClose: () => void;
  onReload: () => void;
}) {
  const t = useTranslations('shell.search');
  return (
    <SearchStateDialog onClose={onClose}>
      <div
        data-slot="search-load-failed"
        className="flex flex-col items-start gap-3"
      >
        <p role="alert" className="text-foreground">
          {t('error')}
        </p>
        <Button onClick={onReload}>{t('reload')}</Button>
      </div>
    </SearchStateDialog>
  );
}
