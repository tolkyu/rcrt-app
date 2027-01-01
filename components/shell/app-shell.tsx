'use client';

import { Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { GlobalSearch } from '@/components/search/global-search';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Button } from '@/components/ui/button';
import { HydrationGate } from '@/components/ui/hydration-gate';
import { mobileNav, navItemsByIds, type NavItemId } from '@/lib/nav';
import { PREFERENCE_COOKIES, writePreference } from '@/lib/preference-cookie';
import { cn } from '@/lib/utils';
import type { VerticalOption } from '@/lib/vertical-filter';
import { ApiError } from '@/lib/api-client';
import type { Me } from '@/lib/schemas/me';
import { BottomNav } from './bottom-nav';
import { BrandMark } from './brand';
import { HeaderSwitcher, type SwitcherKind } from './header-switcher';
import { RealtimeBridge } from './realtime-bridge';
import { Sidebar } from './sidebar';
import { UserMenu } from './user-menu';

const loadTabletMenu = () => import('./tablet-menu');
const TabletMenu = lazy(() =>
  loadTabletMenu().then((module) => ({ default: module.TabletMenu })),
);

const MfaRecovery = lazy(() =>
  import('../settings/mfa-recovery').then((module) => ({
    default: module.MfaRecovery,
  })),
);

export interface AppShellProps {
  readonly navIds: readonly NavItemId[];
  readonly verticals: readonly VerticalOption[];
  readonly verticalFilter: string;
  readonly initialCollapsed: boolean;
  readonly search: boolean;
  readonly searchGrants?: Me['grants'];
  readonly children: ReactNode;
}

export function AppShell({
  navIds,
  verticals,
  verticalFilter,
  initialCollapsed,
  search,
  searchGrants,
  children,
}: AppShellProps) {
  const t = useTranslations('shell');
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const items = useMemo(
    () =>
      navItemsByIds(navIds).map((item) =>
        item.id === 'statistics' &&
        searchGrants?.some(
          (grant) => grant.permission === 'statistics.funnel.read',
        ) &&
        !searchGrants.some((grant) => grant.permission === 'application.read')
          ? { ...item, href: '/statistics/bonuses' }
          : item,
      ),
    [navIds, searchGrants],
  );
  const mobile = useMemo(() => mobileNav(items), [items]);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [vertical, setVertical] = useState(verticalFilter);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [mfaAt, setMfaAt] = useState<{
    pathname: string;
    next: string;
    submittedAt: number;
  } | null>(null);
  if (mfaAt && mfaAt.pathname !== pathname) setMfaAt(null);
  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        if (event.type !== 'updated') return;
        const current = window.location.pathname;
        if (current !== '/settings' && !current.startsWith('/settings/'))
          return;
        if (event.action.type === 'success') setMfaAt(null);
        const error = event.mutation.state.error;
        if (
          event.action.type === 'error' &&
          error instanceof ApiError &&
          error.code === 'MFA_REQUIRED'
        ) {
          setMfaAt({
            pathname: current,
            next: current + window.location.search,
            submittedAt: event.mutation.state.submittedAt,
          });
        }
      }),
    [queryClient],
  );

  const switcherKind: SwitcherKind | null =
    pathname === '/vacancies'
      ? 'vacancies'
      : pathname === '/' && verticals.length > 1
        ? 'dashboard'
        : null;
  const mobileVertical = switcherKind === 'vacancies';

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    writePreference(
      PREFERENCE_COOKIES.sidebar,
      next ? 'collapsed' : 'expanded',
    );
  };

  const changeVertical = (next: string) => {
    setVertical(next);
    writePreference(PREFERENCE_COOKIES.vertical, next);
  };

  return (
    <HydrationGate>
      <div className="min-h-dvh">
        <RealtimeBridge />
        <a
          href="#main"
          className="bg-primary text-primary-foreground sr-only z-60 rounded-lg px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          {t('skipToContent')}
        </a>
        <Sidebar items={items} collapsed={collapsed} />
        <div
          className={cn(
            'flex min-h-dvh min-w-0 flex-col',
            collapsed ? 'lg:pl-(--shell-rail)' : 'lg:pl-(--shell-sidebar)',
          )}
        >
          <header
            data-app-header=""
            className="border-border bg-surface sticky top-0 z-20 flex h-(--shell-header) shrink-0 items-center gap-1 border-b px-3 md:gap-3 md:px-6"
          >
            <Button
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
              aria-expanded={!collapsed}
              onClick={toggleCollapsed}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-5" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="size-5" aria-hidden="true" />
              )}
            </Button>
            <Button
              ref={menuTrigger}
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex lg:hidden"
              aria-label={t('openMenu')}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              onPointerEnter={() =>
                void loadTabletMenu().catch(() => undefined)
              }
              onFocus={() => void loadTabletMenu().catch(() => undefined)}
              onClick={() => setSheetOpen(true)}
            >
              <Menu className="size-5" aria-hidden="true" />
            </Button>
            {sheetOpen && (
              <Suspense fallback={null}>
                <TabletMenu
                  items={items}
                  onClose={() => setSheetOpen(false)}
                  onFocusTrigger={() => menuTrigger.current?.focus()}
                />
              </Suspense>
            )}
            <Link
              href="/"
              aria-label={t('homeLink')}
              className={cn(
                'flex min-h-11 items-center rounded-md md:hidden',
                mobileVertical && 'w-11 shrink-0 justify-center',
              )}
            >
              <BrandMark withWordmark={!mobileVertical} />
            </Link>
            {switcherKind && (
              <div
                className={cn(
                  'hidden min-w-0 md:block',
                  mobileVertical && 'flex flex-1 items-center md:flex-none',
                )}
              >
                <HeaderSwitcher
                  kind={switcherKind}
                  verticals={verticals}
                  value={vertical}
                  onChange={changeVertical}
                />
              </div>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1 md:gap-2">
              {search && <GlobalSearch grants={searchGrants} />}
              <ThemeToggle />
              <UserMenu />
            </div>
          </header>
          <main
            id="main"
            tabIndex={-1}
            className={cn(
              'mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 outline-none md:px-6 md:py-8',
              mobile
                ? 'pb-[calc(7rem+var(--sticky-bar-bottom))] md:pb-8'
                : 'pb-[calc(1.5rem+var(--sticky-bar-bottom))] md:pb-8',
            )}
          >
            {mfaAt && (
              <Suspense fallback={null}>
                <MfaRecovery key={mfaAt.submittedAt} next={mfaAt.next} />
              </Suspense>
            )}
            {children}
          </main>
        </div>
        {mobile && <BottomNav nav={mobile} />}
      </div>
    </HydrationGate>
  );
}
