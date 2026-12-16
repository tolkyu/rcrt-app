'use client';

import { Ellipsis, type LucideIcon } from 'lucide-react';
import { lazy, type ComponentProps } from 'react';
import { Button } from './button';
import { DeferredMenu, useDeferredMenu } from './deferred-menu';

/** What an item may do with the open menu: a pending item keeps it open, then closes it when its work is ready. */
export interface RowMenuHandle {
  keepOpen: () => void;
  close: () => void;
  /** False once the user dismissed the menu (Esc, outside click) or the host closed it. */
  isOpen: () => boolean;
}

export interface RowAction {
  id: string;
  label: string;
  icon?: LucideIcon;
  onSelect: (menu: RowMenuHandle) => void;
  destructive?: boolean;
  /** Waiting for data: a spinner after 150 ms, so a press is never a dead click. */
  pending?: boolean;
  /** Visible under the label because a disabled menu item cannot be focused and touch has no tooltip. */
  disabledReason?: string;
}

const loadMenu = () => import('./row-actions-menu-content');
const RowActionsMenuContent = lazy(loadMenu);

/** `⋯` row menu (G11): the Radix menu loads on first hover/focus (PERF-04); safe actions first, destructive ones after a separator. */
export function RowActionsMenu({
  label,
  actions,
  showLabel = false,
}: {
  label: string;
  actions: readonly RowAction[];
  showLabel?: boolean;
}) {
  const menu = useDeferredMenu(loadMenu);
  if (!actions.length) return null;
  const trigger = (props: ComponentProps<'button'>) => (
    <Button
      type="button"
      {...(showLabel
        ? { variant: 'outline' as const, className: 'h-11' }
        : {
            variant: 'ghost' as const,
            size: 'icon-sm' as const,
            'aria-label': label,
            className: 'text-muted-foreground pointer-coarse:size-11',
          })}
      data-slot="row-actions-trigger"
      {...props}
    >
      <Ellipsis aria-hidden="true" />
      {showLabel && label}
    </Button>
  );
  return (
    <DeferredMenu menu={menu} trigger={trigger}>
      {(openedBy, menuTrigger) => (
        <RowActionsMenuContent
          trigger={menuTrigger}
          openedBy={openedBy}
          actions={actions}
          align={showLabel ? 'start' : 'end'}
        />
      )}
    </DeferredMenu>
  );
}
