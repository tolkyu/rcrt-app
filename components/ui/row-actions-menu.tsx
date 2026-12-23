'use client';

import { Ellipsis, type LucideIcon } from 'lucide-react';
import { lazy, type ComponentProps } from 'react';
import { Button } from './button';
import { DeferredMenu, useDeferredMenu } from './deferred-menu';

export interface RowMenuHandle {
  keepOpen: () => void;
  close: () => void;
  isOpen: () => boolean;
}

export interface RowAction {
  id: string;
  label: string;
  icon?: LucideIcon;
  onSelect: (menu: RowMenuHandle) => void;
  destructive?: boolean;
  pending?: boolean;
  disabledReason?: string;
}

interface MenuProps {
  label: string;
  actions: readonly RowAction[];
  showLabel?: boolean;
}

const loadMenu = () => import('./row-actions-menu-content');
const RowActionsMenuContent = lazy(loadMenu);

export function RowActionsMenu(props: MenuProps) {
  return props.actions.length ? <DeferredRowMenu {...props} /> : null;
}

function DeferredRowMenu({ label, actions, showLabel = false }: MenuProps) {
  const menu = useDeferredMenu(loadMenu);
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
