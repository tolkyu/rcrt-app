'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { memo } from 'react';
import { Button } from '@/components/ui/button';
import { STAGE_ICONS } from '@/components/ui/stage-chip';
import {
  BOARD_COUNT_CAP,
  BOARD_SOFT_LIMIT,
} from '@/lib/application-board-options';
import { daysInStage } from '@/lib/application-board';
import type {
  BoardCard,
  BoardColumn,
  BoardStage,
} from '@/lib/schemas/application-board';
import { cn } from '@/lib/utils';
import { BoardCardView } from './board-card';
import { columnDomId, columnHeadingId, STAGE_DOT } from './board-stage-meta';
import type { BoardOpening, OpenBoardAction } from './board-types';

export type ColumnDrop = 'idle' | 'allowed' | 'forbidden';
export type PageState = 'idle' | 'loading' | 'error';

export interface ColumnGhost {
  readonly id: string;
  readonly name: string;
}

export function useColumnCount() {
  const t = useTranslations('candidates.board');
  const format = useFormatter();
  return (column: BoardColumn) =>
    isOverCap(column)
      ? t('countOver', { limit: BOARD_COUNT_CAP })
      : format.number(column.count);
}

const isOverCap = (column: BoardColumn) => column.countCapped;

export const BoardColumnView = memo(function BoardColumnView({
  column,
  hidden,
  now,
  drop,
  reason,
  ghost,
  draggingId,
  pending,
  page,
  onOpen,
  onLoadMore,
}: {
  column: BoardColumn;
  hidden: boolean;
  now: Date;
  drop: ColumnDrop;
  reason: string | null;
  ghost: ColumnGhost | null;
  draggingId: string | null;
  pending: BoardOpening | null;
  page: PageState;
  onOpen: OpenBoardAction;
  onLoadMore: (stage: BoardStage) => void;
}) {
  const t = useTranslations('candidates.board');
  const tList = useTranslations('candidates.list');
  const tStages = useTranslations('candidates.stages');
  const tCommon = useTranslations('common');
  const columnCount = useColumnCount();
  const stage = column.stage;
  const label = tStages(stage);
  const Icon = STAGE_ICONS[stage];
  const countText = columnCount(column);
  const countLabel = isOverCap(column)
    ? t('countOverLabel', { stage: label, limit: BOARD_COUNT_CAP })
    : t('countLabel', { stage: label, count: column.count });
  const atLimit = column.items.length >= BOARD_SOFT_LIMIT;
  return (
    <section
      id={columnDomId(stage)}
      data-board-column={stage}
      data-drop={drop}
      aria-labelledby={columnHeadingId(stage)}
      className={cn(
        'bg-surface-muted flex min-w-0 flex-col gap-2 rounded-xl p-2 md:w-76 md:shrink-0 md:self-start',
        hidden && 'max-md:hidden',
        drop === 'allowed' && 'outline-brand outline-2 outline-dashed',
        drop === 'forbidden' &&
          'cursor-not-allowed [&>*:not([data-board-reason])]:opacity-50',
      )}
    >
      <h2
        id={columnHeadingId(stage)}
        aria-label={countLabel}
        className="border-border bg-surface flex h-10 min-w-0 items-center gap-2 rounded-lg border px-3 text-sm font-semibold"
      >
        <span
          aria-hidden="true"
          className={cn('size-1.5 shrink-0 rounded-full', STAGE_DOT[stage])}
        />
        <Icon
          aria-hidden="true"
          className="text-muted-foreground size-4 shrink-0"
        />
        <span
          title={label}
          className="min-w-0 flex-1 truncate whitespace-nowrap"
        >
          {label}
        </span>
        <span
          aria-hidden="true"
          className="bg-surface-muted text-muted-foreground rounded-full px-2 text-xs tabular-nums"
        >
          {countText}
        </span>
      </h2>
      {reason && (
        <p
          aria-hidden="true"
          data-board-reason
          className="bg-warning-subtle text-warning-text rounded-lg px-3 py-2 text-xs"
        >
          {reason}
        </p>
      )}
      {column.items.length === 0 && !ghost ? (
        <p className="text-muted-foreground px-2 py-6 text-center text-sm">
          {t('columnEmpty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {ghost && (
            <li
              aria-hidden="true"
              data-board-ghost={ghost.id}
              className="border-brand bg-surface/50 text-muted-foreground flex min-h-24 items-center rounded-xl border border-dashed px-3 text-sm [overflow-wrap:anywhere]"
            >
              {ghost.name}
            </li>
          )}
          {column.items.map((card: BoardCard) => (
            <BoardCardView
              key={card.id}
              card={card}
              stageLabel={label}
              days={daysInStage(card.stageEnteredAt, now)}
              dragging={draggingId === card.id}
              busy={pending?.card.id === card.id ? pending.kind : null}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
      {page === 'error' && (
        <p className="text-error-text px-2 text-xs" role="alert">
          {t('pageFailed')}
        </p>
      )}
      {atLimit ? (
        <p className="text-muted-foreground px-2 text-xs">
          {t('softLimit', { count: column.items.length })}
        </p>
      ) : (
        column.nextCursor !== null && (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full md:h-10"
            aria-disabled={page === 'loading'}
            onClick={() => onLoadMore(stage)}
          >
            {page === 'error'
              ? tCommon('retry')
              : page === 'loading'
                ? tList('loadingMore')
                : tList('loadMore')}
          </Button>
        )
      )}
    </section>
  );
});
