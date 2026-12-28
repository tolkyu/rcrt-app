'use client';

import { useTranslations } from 'next-intl';
import { Ellipsis } from 'lucide-react';
import { lazy, Suspense, useContext, useState } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import {
  RowActionsMenu,
  type RowAction,
  type RowMenuHandle,
} from '@/components/ui/row-actions-menu';
import { cardMenuPlan } from '@/lib/application-board';
import { loadOrReload } from '@/lib/load-or-reload';
import type { BoardCard } from '@/lib/schemas/application-board';
import { BoardFirstDay } from './board-first-day';
import type { OpenBoardAction } from './board-types';
import { useDropReason } from './use-drop-reason';

const loadSheet = () =>
  import('@/components/ui/row-actions-sheet').then((module) => ({
    default: module.RowActionsSheet,
  }));
const PhoneSheet = lazy(() => loadOrReload(loadSheet));

function PhoneMenu({
  label,
  title,
  actions,
}: {
  label: string;
  title: string;
  actions: readonly RowAction[];
}) {
  const [requested, setRequested] = useState(false);
  const placeholder = (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={label}
      aria-haspopup="dialog"
      data-slot="row-actions-trigger"
      className="size-11 shrink-0"
      onPointerEnter={() => void loadSheet().catch(() => undefined)}
      onClick={() => setRequested(true)}
    >
      <Ellipsis aria-hidden="true" />
    </Button>
  );
  if (!requested) return placeholder;
  return (
    <LoadBoundary fallback={placeholder} onError={() => setRequested(false)}>
      <Suspense fallback={placeholder}>
        <PhoneSheet defaultOpen label={label} title={title} actions={actions} />
      </Suspense>
    </LoadBoundary>
  );
}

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
  const dropReason = useDropReason();
  const [pending, setPending] = useState<string | null>(null);
  const confirms = useContext(BoardFirstDay);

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

  const plan = cardMenuPlan(card, confirms);
  if (!plan.usable) return null;
  const moves = plan.targets.map((target): RowAction => {
    const id = `move-${target.stage}`;
    if (!('move' in target))
      return {
        id,
        label: tStages(target.stage),
        disabledReason: dropReason(target.reason),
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
        <PhoneMenu label={label} title={t('menu.trigger')} actions={actions} />
      </span>
    </>
  );
}
