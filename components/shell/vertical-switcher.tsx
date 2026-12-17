'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, type ComponentProps } from 'react';
import { DeferredMenu, useDeferredMenu } from '@/components/ui/deferred-menu';
import { ALL_VERTICALS, type VerticalOption } from '@/lib/vertical-filter';

const loadMenu = () => import('./vertical-switcher-menu');
const VerticalSwitcherMenu = lazy(loadMenu);

export function VerticalSwitcher({
  verticals,
  value,
  onChange,
  showSingle = false,
  unknownLabel,
}: {
  verticals: readonly VerticalOption[];
  value: string;
  onChange: (value: string) => void;
  showSingle?: boolean;
  unknownLabel?: string;
}) {
  const t = useTranslations('shell');
  const menu = useDeferredMenu(loadMenu);
  if (!showSingle && verticals.length < 2) return null;
  const selected = verticals.find((vertical) => vertical.id === value);
  const label =
    selected?.name ??
    (value !== ALL_VERTICALS ? unknownLabel : undefined) ??
    t('allVerticals');
  const trigger = (props: ComponentProps<'button'>) => (
    <button
      type="button"
      aria-label={t('verticalFilter', { name: label })}
      title={label}
      className="border-border bg-surface text-foreground hover:bg-surface-muted flex h-11 max-w-full min-w-0 items-center gap-1 rounded-lg border px-2 text-sm font-medium md:h-10 md:max-w-56 md:gap-2 md:px-3 pointer-coarse:h-11"
      {...props}
    >
      <span className="truncate">{label}</span>
      <ChevronDown
        className="text-muted-foreground size-4 shrink-0"
        aria-hidden="true"
      />
    </button>
  );
  return (
    <DeferredMenu menu={menu} trigger={trigger}>
      {(openedBy, menuTrigger) => (
        <VerticalSwitcherMenu
          trigger={menuTrigger}
          openedBy={openedBy}
          verticals={verticals}
          value={value}
          unknownLabel={unknownLabel}
          onChange={onChange}
        />
      )}
    </DeferredMenu>
  );
}
