'use client';

import { LogOut } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet';
import { isActivePath, type NavItem } from '@/lib/nav';
import { cn } from '@/lib/utils';
import { useLogout } from './use-logout';

export function MoreSheet({
  items,
  open,
  onOpenChange,
  onFocusTrigger,
}: {
  items: readonly NavItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onFocusTrigger: () => void;
}) {
  const t = useTranslations('shell');
  const tNav = useTranslations('nav');
  const tCommon = useTranslations('common');
  const pathname = usePathname();
  const logout = useLogout();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={tCommon('close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onFocusTrigger();
        }}
      >
        <div className="bg-border mx-auto mt-2 h-1 w-10 rounded-full" />
        <div className="px-5 pt-2">
          <SheetTitle>{t('moreTitle')}</SheetTitle>
          <SheetDescription className="sr-only">
            {t('moreDescription')}
          </SheetDescription>
        </div>
        <ul className="flex flex-col gap-1 px-3 pb-4">
          {items.map((item) => {
            const active = isActivePath(pathname, item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onOpenChange(false)}
                  className={cn(
                    'flex min-h-12 items-center gap-3 rounded-lg px-3 text-base font-medium',
                    active
                      ? 'bg-primary-subtle text-link'
                      : 'text-foreground hover:bg-surface-muted active:bg-surface-muted',
                  )}
                >
                  <Icon
                    className={cn(
                      'size-5',
                      active ? 'text-link' : 'text-muted-foreground',
                    )}
                    aria-hidden="true"
                  />
                  {tNav(item.id)}
                </Link>
              </li>
            );
          })}
          <li className="border-border mt-1 border-t pt-2">
            <button
              type="button"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
              className="text-error-text hover:bg-destructive-subtle active:bg-destructive-subtle flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-base font-medium disabled:opacity-60"
            >
              <LogOut className="size-5" aria-hidden="true" />
              {logout.isPending ? t('loggingOut') : t('logout')}
            </button>
          </li>
        </ul>
      </SheetContent>
    </Sheet>
  );
}
