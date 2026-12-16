'use client';

import { Ellipsis } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { isActivePath, type MobileNav } from '@/lib/nav';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';
import type { MoreSheet } from './more-navigation';

const loadMoreNavigation = () => import('./more-navigation');

const slotClass =
  'active:bg-surface-muted flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium';

export function BottomNav({ nav }: { nav: MobileNav }) {
  const t = useTranslations('shell');
  const tNav = useTranslations('nav');
  const pathname = usePathname();
  const hydrated = useHydrated();
  const hasMore = nav.more.length > 0;
  const moreActive = nav.more.some((item) => isActivePath(pathname, item.href));
  const moreButton = useRef<HTMLButtonElement>(null);
  const [Sheet, setSheet] = useState<typeof MoreSheet | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (hasMore) loadMoreNavigation().catch(() => undefined);
  }, [hasMore]);
  const openMore = () => {
    loadMoreNavigation().then(
      (module) => {
        setSheet(() => module.MoreSheet);
        setOpen(true);
      },
      () => window.location.reload(),
    );
  };
  return (
    <nav
      aria-label={t('mobileNav')}
      data-bottom-nav=""
      className="border-border bg-surface fixed inset-x-0 bottom-0 z-20 border-t pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] md:hidden"
    >
      <ul className="flex h-16 items-stretch gap-1 px-2 py-1.5">
        {nav.bar.map((item) => {
          const active = isActivePath(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="flex flex-1">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  slotClass,
                  active ? 'text-link' : 'text-muted-foreground',
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="max-w-full truncate">{tNav(item.id)}</span>
              </Link>
            </li>
          );
        })}
        {hasMore && (
          <li className="flex flex-1">
            <button
              ref={moreButton}
              type="button"
              disabled={!hydrated}
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={openMore}
              className={cn(
                slotClass,
                moreActive ? 'text-link' : 'text-muted-foreground',
              )}
            >
              <Ellipsis className="size-5" aria-hidden="true" />
              <span>{t('more')}</span>
            </button>
            {Sheet && (
              <Sheet
                items={nav.more}
                open={open}
                onOpenChange={setOpen}
                onFocusTrigger={() => moreButton.current?.focus()}
              />
            )}
          </li>
        )}
      </ul>
    </nav>
  );
}
