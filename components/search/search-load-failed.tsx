'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export function SearchLoadFailed({
  onClose,
  onReload,
}: {
  onClose: () => void;
  onReload: () => void;
}) {
  const t = useTranslations('shell.search');
  const tCommon = useTranslations('common');
  return (
    <div
      data-slot="search-load-failed"
      className="border-border bg-surface z-popover fixed top-[calc(var(--shell-header)+0.5rem)] right-3 flex w-[min(20rem,calc(100vw-1.5rem))] flex-col gap-3 rounded-xl border p-4 text-sm shadow-lg md:right-6"
    >
      <p role="alert" className="text-foreground">
        {t('error')}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {tCommon('close')}
        </Button>
        <Button onClick={onReload}>{t('reload')}</Button>
      </div>
    </div>
  );
}
