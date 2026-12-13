'use client';

import { Loader2, Search } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Button } from '@/components/ui/button';
import { lastFocusedElement } from '@/lib/last-focus';
import type { Me } from '@/lib/schemas/me';
import { SearchLoadFailed } from './search-load-failed';

const loadPalette = () => import('./search-palette');
type PaletteComponent = Awaited<
  ReturnType<typeof loadPalette>
>['SearchPalette'];

const preload = () => void loadPalette().catch(() => undefined);

const MODAL_SELECTOR = [
  '[role="alertdialog"]',
  '[role="dialog"][aria-modal="true"]',
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="sheet-content"]',
].join(',');

const insideOtherModal = () =>
  Array.from(document.querySelectorAll(MODAL_SELECTOR)).some(
    (dialog) => dialog.getAttribute('data-slot') !== 'search-palette',
  );

const subscribeNothing = () => () => undefined;
const isApplePlatform = () => /Mac|iPhone|iPad/.test(navigator.platform);

const NO_GRANTS: Me['grants'] = [];

export function GlobalSearch({
  grants = NO_GRANTS,
}: {
  grants?: Me['grants'];
}) {
  const t = useTranslations('shell.search');
  const scopeKey = JSON.stringify(grants);
  const pathname = usePathname();
  const [request, setRequest] = useState<{
    scope: string;
    path: string | null;
    failed: boolean;
  } | null>(null);
  const [Palette, setPalette] = useState<PaletteComponent | null>(null);
  if (
    request !== null &&
    (request.scope !== scopeKey || (!Palette && request.path !== pathname))
  )
    setRequest(null);
  const current = request?.scope === scopeKey ? request : null;
  const open = current !== null;
  const failed = current?.failed === true;
  const waiting = open && !failed && !Palette;
  const dismissable = open && !Palette;
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const close = useCallback(() => setRequest(null), []);
  const openSearch = useCallback(
    (trigger?: HTMLElement) => {
      if (open && !failed) return;
      const active = document.activeElement;
      opener.current =
        trigger ??
        (active instanceof HTMLElement && active !== document.body
          ? active
          : lastFocusedElement());
      setRequest({ scope: scopeKey, path: pathname, failed: false });
    },
    [open, failed, scopeKey, pathname],
  );
  useEffect(() => {
    if (open) return;
    const target = opener.current;
    opener.current = null;
    const active = document.activeElement;
    if (target?.isConnected && (!active || active === document.body))
      target.focus();
  }, [open]);
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    loadPalette().then(
      (module) => {
        if (!live) return;
        if (insideOtherModal()) close();
        else setPalette(() => module.SearchPalette);
      },
      () => {
        if (live) setRequest((value) => value && { ...value, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [waiting, close]);
  useEffect(() => {
    if (!dismissable) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target))
        return;
      opener.current = null;
      close();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [dismissable, close]);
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
      openSearch();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSearch]);

  return (
    <div ref={root} className="contents">
      <Button
        variant="ghost"
        size="icon"
        className="xl:hidden"
        aria-label={t('open')}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        aria-busy={waiting}
        onPointerDown={preload}
        onFocus={preload}
        onClick={(event) => openSearch(event.currentTarget)}
      >
        {waiting ? (
          <Loader2
            className="size-5 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : (
          <Search className="size-5" aria-hidden="true" />
        )}
      </Button>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        aria-busy={waiting}
        onPointerEnter={preload}
        onPointerDown={preload}
        onFocus={preload}
        onClick={(event) => openSearch(event.currentTarget)}
        className="border-border bg-surface-muted text-muted-foreground hover:bg-surface-muted/70 hidden h-10 w-80 items-center gap-2 rounded-lg border px-3 text-sm xl:flex"
      >
        {waiting ? (
          <Loader2
            className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : (
          <Search className="size-4 shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{t('open')}</span>
        <kbd
          aria-hidden="true"
          className="border-border bg-surface rounded border px-1.5 py-0.5 font-sans text-xs"
        >
          {mac ? t('shortcutMac') : t('shortcut')}
        </kbd>
      </button>
      <span aria-live="polite" className="sr-only">
        {waiting ? t('loading') : ''}
      </span>
      {failed && (
        <SearchLoadFailed
          onClose={close}
          onReload={() => window.location.reload()}
        />
      )}
      {open && Palette && (
        <Palette key={scopeKey} onClose={close} grants={grants} />
      )}
    </div>
  );
}
