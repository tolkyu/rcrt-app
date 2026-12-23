'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { BoardStage } from '@/lib/schemas/application-board';
import { cn } from '@/lib/utils';
import { columnDomId } from './board-stage-meta';

export interface StageTab {
  readonly stage: BoardStage;
  readonly count: string;
  readonly label: string;
}

export function BoardStageTabs({
  tabs,
  active,
  onSelect,
}: {
  tabs: readonly StageTab[];
  active: BoardStage;
  onSelect: (stage: BoardStage) => void;
}) {
  const t = useTranslations('candidates.board');
  const refs = useRef(new Map<BoardStage, HTMLButtonElement>());
  const shown = useRef(false);
  useEffect(() => {
    if (!shown.current) {
      shown.current = true;
      refs.current
        .get(active)
        ?.scrollIntoView({ inline: 'center', block: 'nearest' });
      return;
    }
    refs.current.get(active)?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [active]);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target =
      event.key === 'ArrowRight'
        ? index + 1
        : event.key === 'ArrowLeft'
          ? index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : null;
    const next = target === null ? undefined : tabs[target];
    if (!next) return;
    event.preventDefault();
    onSelect(next.stage);
    refs.current.get(next.stage)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={t('stagesLabel')}
      className="border-border -mx-4 mb-3 flex overflow-x-auto border-b px-4 md:hidden"
    >
      {tabs.map((tab, index) => {
        const selected = tab.stage === active;
        return (
          <button
            key={tab.stage}
            ref={(node) => {
              if (node) refs.current.set(tab.stage, node);
              else refs.current.delete(tab.stage);
            }}
            type="button"
            role="tab"
            id={`board-tab-${tab.stage}`}
            aria-selected={selected}
            aria-controls={columnDomId(tab.stage)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(tab.stage)}
            onKeyDown={(event) => move(event, index)}
            className={cn(
              'focus-visible:ring-ring -mb-px h-11 shrink-0 border-b-2 px-3 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2',
              selected
                ? 'border-brand text-link'
                : 'text-muted-foreground border-transparent',
            )}
          >
            {tab.label} <span className="tabular-nums">{tab.count}</span>
          </button>
        );
      })}
    </div>
  );
}
