'use client';

import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';

const loadPalette = () => import('./search-palette');
const SearchPalette = lazy(() =>
  loadPalette().then((module) => ({ default: module.SearchPalette })),
);

const preload = () => void loadPalette().catch(() => undefined);

const insideOtherModal = () =>
  Array.from(
    document.querySelectorAll('[role="dialog"], [role="alertdialog"]'),
  ).some((dialog) => dialog.getAttribute('data-slot') !== 'search-palette');

const subscribeNothing = () => () => undefined;
const isApplePlatform = () => /Mac|iPhone|iPad/.test(navigator.platform);

export function GlobalSearch() {
  const t = useTranslations('shell.search');
  const [open, setOpen] = useState(false);
  const mac = useSyncExternalStore(
    subscribeNothing,
    isApplePlatform,
    () => false,
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.code !== 'KeyK' ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing
      )
        return;
      const target = event.target;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (insideOtherModal()) return;
      event.preventDefault();
      preload();
      setOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="xl:hidden"
        aria-label={t('open')}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setOpen(true)}
      >
        <Search className="size-5" aria-hidden="true" />
      </Button>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => setOpen(true)}
        className="border-border bg-surface-muted text-muted-foreground hover:bg-surface-muted/70 hidden h-10 w-80 items-center gap-2 rounded-lg border px-3 text-sm xl:flex"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-left">{t('open')}</span>
        <kbd
          aria-hidden="true"
          className="border-border bg-surface rounded border px-1.5 py-0.5 font-sans text-xs"
        >
          {mac ? t('shortcutMac') : t('shortcut')}
        </kbd>
      </button>
      {open && (
        <LoadBoundary fallback={null} onError={() => setOpen(false)}>
          <Suspense fallback={null}>
            <SearchPalette onClose={() => setOpen(false)} />
          </Suspense>
        </LoadBoundary>
      )}
    </>
  );
}
