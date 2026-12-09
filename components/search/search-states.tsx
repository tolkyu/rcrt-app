'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

const overlayClass = 'z-dialog fixed inset-0 bg-black/40 dark:bg-black/60';
const panelClass =
  'border-border bg-surface z-dialog fixed inset-x-0 top-0 rounded-b-xl border-b p-4 pt-[max(1rem,env(safe-area-inset-top))] shadow-lg md:inset-x-auto md:top-[12vh] md:left-1/2 md:w-[min(28rem,calc(100vw-2rem))] md:-translate-x-1/2 md:rounded-xl md:border';

export function SearchLoading() {
  const t = useTranslations('shell.search');
  return (
    <>
      <div aria-hidden="true" className={overlayClass} />
      <div
        role="status"
        className={`${panelClass} text-muted-foreground flex items-center gap-2 text-sm`}
      >
        <Loader2
          className="size-4 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        {t('loading')}
      </div>
    </>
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
  const tCommon = useTranslations('common');
  const reload = useRef<HTMLButtonElement>(null);
  useEffect(() => reload.current?.focus(), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <>
      <div aria-hidden="true" className={overlayClass} />
      <div
        role="alert"
        data-slot="search-load-failed"
        className={`${panelClass} flex flex-col gap-3 text-sm`}
      >
        <p className="text-foreground">{t('error')}</p>
        <div className="flex flex-wrap gap-2">
          <Button ref={reload} onClick={onReload}>
            {t('reload')}
          </Button>
          <Button variant="outline" onClick={onClose}>
            {tCommon('close')}
          </Button>
        </div>
      </div>
    </>
  );
}
