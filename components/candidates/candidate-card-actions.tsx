'use client';

import { Ellipsis, Share2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { DeferredMenu, useDeferredMenu } from '@/components/ui/deferred-menu';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { lazy, useState, type Ref, type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export type CardDialog =
  'add' | 'transfer' | 'former' | 'unflag' | 'merge' | 'delete';

const shown = (element: HTMLElement) => element.checkVisibility?.() !== false;

export function focusCardAction(root: HTMLElement | null, dialog: CardDialog) {
  const own = root?.querySelector<HTMLElement>(
    `[data-card-action="${dialog}"]`,
  );
  if (own && shown(own)) return own.focus();
  const triggers = root?.querySelectorAll<HTMLElement>(
    '[data-card-more] button',
  );
  const trigger = [...(triggers ?? [])].find(shown);
  (trigger ?? root?.querySelector<HTMLElement>('h1'))?.focus();
}

interface DialogAction {
  id: CardDialog;
  label: string;
  variant: 'outline' | 'destructive-soft';
}

export function CandidateCardActions({
  card,
  onOpen,
  shareRef,
  sharing,
  onShare,
}: {
  card: CandidateCard;
  onOpen: (dialog: CardDialog) => void;
  shareRef: Ref<HTMLButtonElement>;
  sharing: boolean;
  onShare: () => void;
}) {
  const t = useTranslations('candidates.actions');
  const action = (
    allowed: boolean,
    id: CardDialog,
    label: string,
    variant: DialogAction['variant'] = 'outline',
  ): DialogAction | null => (allowed ? { id, label, variant } : null);
  const add = action(card.canAddToVacancy, 'add', t('addToVacancy'));
  const transfer = action(card.canTransfer, 'transfer', t('transfer'));
  const remove = action(
    card.canDelete,
    'delete',
    t('delete'),
    'destructive-soft',
  );
  const rare: CardMenuAction[] = [];
  if (card.canSetFormerEmployee && card.formerEmployee === false)
    rare.push({ id: 'former', variant: 'outline' });
  if (card.canClearFormerEmployee)
    rare.push({ id: 'unflag', variant: 'outline' });
  if (card.canMerge) rare.push({ id: 'merge', variant: 'outline' });
  const inline = [add, transfer, remove].filter((item) => item !== null);
  const primary = card.canEdit ? null : (inline[0]?.id ?? null);
  const collapsed =
    inline.length + rare.length + Number(card.canEdit) > 2
      ? inline.filter((item) => item.id !== primary)
      : [];
  const onPhone = [
    ...collapsed.filter((item) => item.id !== 'delete'),
    ...rare,
    ...collapsed.filter((item) => item.id === 'delete'),
  ];
  const menu = (
    actions: readonly CardMenuAction[],
    className: string,
    showLabel: boolean,
  ) =>
    actions.length > 0 && (
      <span data-card-more className={className}>
        <CardMoreTrigger
          key={actions.map((item) => item.id).join(':')}
          showLabel={showLabel}
          label={t('more')}
          actions={actions}
          onOpen={onOpen}
        />
      </span>
    );
  const button = (item: DialogAction | null) =>
    item && (
      <Button
        data-card-action={item.id}
        type="button"
        variant={item.variant}
        className={cn('h-11', collapsed.includes(item) && 'max-md:hidden')}
        onClick={() => onOpen(item.id)}
      >
        {item.label}
      </Button>
    );
  return (
    <>
      {button(add)}
      {card.canEdit && (
        <Button asChild variant="outline" className="h-11">
          <Link href={`/candidates/${card.id}/edit`}>{t('edit')}</Link>
        </Button>
      )}
      {button(transfer)}
      {button(remove)}
      <Button
        ref={shareRef}
        type="button"
        variant="outline"
        className={cn(
          'h-11',
          collapsed.length > 0 && 'max-md:w-11 max-md:px-0',
        )}
        aria-disabled={sharing}
        onClick={onShare}
      >
        <Share2 aria-hidden="true" />
        <span className={cn(collapsed.length > 0 && 'max-md:sr-only')}>
          {t('share')}
        </span>
      </Button>
      {menu(onPhone, 'md:hidden', true)}
      {menu(rare, 'max-md:hidden [&>button]:size-11', false)}
    </>
  );
}

export type CardMenuAction = Pick<DialogAction, 'id' | 'variant'>;
const loadMenu = () => import('./candidate-card-more-menu');
const CardMoreContent = lazy(loadMenu);
function CardMoreTrigger({
  label,
  showLabel,
  actions,
  onOpen,
}: {
  label: string;
  showLabel: boolean;
  actions: readonly CardMenuAction[];
  onOpen: (dialog: CardDialog) => void;
}) {
  const menu = useDeferredMenu(loadMenu);
  const [dismissed, setDismissed] = useState(false);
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
      onKeyDown={(event) => {
        if (event.key === 'Escape') setDismissed(true);
        else {
          if (['Enter', ' ', 'ArrowDown'].includes(event.key))
            setDismissed(false);
          props.onKeyDown?.(event);
        }
      }}
      onPointerDown={(event) => {
        if (event.button === 0 && !event.ctrlKey) setDismissed(false);
        props.onPointerDown?.(event);
      }}
      onBlur={(event) => {
        if (!(
          event.relatedTarget instanceof Element &&
          event.relatedTarget.closest('[role="menu"]')
        ))
          setDismissed(true);
      }}
    >
      <Ellipsis aria-hidden="true" />
      {showLabel && label}
    </Button>
  );
  return (
    <DeferredMenu
      menu={{ ...menu, openedBy: dismissed ? null : menu.openedBy }}
      trigger={trigger}
    >
      {(openedBy, menuTrigger) => (
        <CardMoreContent
          trigger={menuTrigger}
          openedBy={openedBy}
          actions={actions}
          onOpen={onOpen}
          align={showLabel ? 'start' : 'end'}
        />
      )}
    </DeferredMenu>
  );
}
