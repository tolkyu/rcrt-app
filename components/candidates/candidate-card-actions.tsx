'use client';

import {
  ArrowRightLeft,
  Share2,
  Trash2,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { Ref } from 'react';
import { cn } from '@/lib/utils';

export type CardDialog = 'add' | 'transfer' | 'delete';

export function focusCardAction(root: HTMLElement | null, dialog: CardDialog) {
  const own = root?.querySelector<HTMLElement>(
    `[data-card-action="${dialog}"]`,
  );
  if (own?.checkVisibility?.() === false)
    root?.querySelector<HTMLElement>('[data-card-more] button')?.focus();
  else own?.focus();
}

interface DialogAction {
  id: CardDialog;
  label: string;
  icon: LucideIcon;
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
    icon: LucideIcon,
    variant: DialogAction['variant'] = 'outline',
  ): DialogAction | null => (allowed ? { id, label, icon, variant } : null);
  const add = action(card.canAddToVacancy, 'add', t('addToVacancy'), UserPlus);
  const transfer = action(
    card.canTransfer,
    'transfer',
    t('transfer'),
    ArrowRightLeft,
  );
  const remove = action(
    card.canDelete,
    'delete',
    t('delete'),
    Trash2,
    'destructive-soft',
  );
  const dialogs = [add, transfer, remove].filter((item) => item !== null);
  const primary = card.canEdit ? null : (dialogs[0]?.id ?? null);
  const collapsed =
    dialogs.length + Number(card.canEdit) > 2
      ? dialogs.filter((item) => item.id !== primary)
      : [];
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
      {collapsed.length > 0 && (
        <span data-card-more className="md:hidden">
          <RowActionsMenu
            showLabel
            label={t('more')}
            actions={collapsed.map((item) => ({
              id: item.id,
              label: item.label,
              icon: item.icon,
              destructive: item.variant === 'destructive-soft',
              onSelect: () => onOpen(item.id),
            }))}
          />
        </span>
      )}
    </>
  );
}
