'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  RowActionsMenu,
  type RowAction,
  type RowMenuHandle,
} from '@/components/ui/row-actions-menu';
import { RowActionsSheet } from '@/components/ui/row-actions-sheet';
import { cardMenuPlan } from '@/lib/application-board';
import type { BoardCard } from '@/lib/schemas/application-board';
import type { OpenBoardAction } from './board-types';

export default function BoardCardMenu({
  card,
  name,
  onOpen,
}: {
  card: BoardCard;
  name: string;
  onOpen: OpenBoardAction;
}) {
  const t = useTranslations('candidates.board');
  const tStages = useTranslations('candidates.stages');
  const tClose = useTranslations('candidates.close');
  const [pending, setPending] = useState<string | null>(null);

  const run =
    (id: string, start: (wanted: () => boolean) => Promise<boolean>) =>
    ({ keepOpen, close, isOpen }: RowMenuHandle) => {
      keepOpen();
      setPending(id);
      start(isOpen)
        .catch(() => false)
        .then(() => {
          setPending(null);
          close();
        });
    };

  const plan = cardMenuPlan(card);
  if (!plan.usable) return null;
  const moves = plan.targets.map((target): RowAction => {
    const id = `move-${target.stage}`;
    if (!('move' in target))
      return {
        id,
        label: tStages(target.stage),
        disabledReason: t(`drop.${target.reason}`),
        onSelect: () => undefined,
      };
    const { move } = target;
    return {
      id,
      label: tStages(target.stage),
      pending: pending === id,
      onSelect: run(id, (wanted) =>
        onOpen({ kind: move.kind, card, ghost: false }, wanted),
      ),
    };
  });
  const closes = plan.closes.map((kind): RowAction => ({
    id: kind,
    label: tClose(kind),
    destructive: true,
    pending: pending === kind,
    onSelect: run(kind, (wanted) =>
      onOpen({ kind, card, ghost: false }, wanted),
    ),
  }));
  const actions = [...moves, ...closes];
  const label = t('menu.triggerFor', { name });
  return (
    <>
      <span data-card-more className="max-md:hidden">
        <RowActionsMenu label={label} actions={actions} />
      </span>
      <span data-card-more className="md:hidden">
        <RowActionsSheet
          label={label}
          title={t('menu.trigger')}
          actions={actions}
        />
      </span>
    </>
  );
}
