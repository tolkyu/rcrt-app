'use client';

import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  MineField,
  VacancyField,
  VerticalField,
  type VacancyChoice,
} from './board-filter-fields';

export interface BoardToolbarProps {
  verticals: readonly { readonly id: string; readonly name: string }[];
  verticalId: string;
  vacancy: VacancyChoice | null;
  mine: boolean;
  canMine: boolean;
  filtered: boolean;
  activeCount: number;
  updatedAt: Date | null;
  refreshing: boolean;
  onVertical: (id: string) => void;
  onVacancy: (choice: VacancyChoice | null) => void;
  onMine: (mine: boolean) => void;
  onReset: () => void;
  onRefresh: () => void;
  onOpenSheet: () => void;
}

export function BoardToolbar(props: BoardToolbarProps) {
  const t = useTranslations('candidates.board');
  const tList = useTranslations('candidates.list');
  const {
    verticals,
    verticalId,
    vacancy,
    mine,
    canMine,
    filtered,
    activeCount,
    updatedAt,
    refreshing,
  } = props;
  const refresh = (
    <div className="flex items-center gap-2 md:ml-auto">
      {updatedAt && (
        <span className="text-muted-foreground text-xs whitespace-nowrap max-md:hidden">
          {t('updated', { at: updatedAt })}
        </span>
      )}
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={t('refresh')}
        title={t('refresh')}
        aria-disabled={refreshing}
        onClick={props.onRefresh}
        className="max-md:hidden"
      >
        <RefreshCw
          aria-hidden="true"
          className={
            refreshing ? 'animate-spin motion-reduce:animate-none' : ''
          }
        />
      </Button>
    </div>
  );
  return (
    <section aria-label={t('filtersLabel')} className="mb-4 min-w-0">
      <div className="flex min-w-0 flex-wrap items-end gap-3 max-md:hidden">
        <VerticalField
          id="board-vertical"
          verticals={verticals}
          value={verticalId}
          onChange={props.onVertical}
          className="w-56"
        />
        <VacancyField
          id="board-vacancy"
          verticalId={verticalId}
          value={vacancy}
          onChange={props.onVacancy}
          className="w-96"
        />
        {canMine && (
          <MineField
            id="board-mine"
            checked={mine}
            onChange={props.onMine}
            className="h-10"
          />
        )}
        {filtered && (
          <Button variant="outline" className="md:px-2" onClick={props.onReset}>
            {tList('resetFilters')}
          </Button>
        )}
        {refresh}
      </div>
      <div className="flex items-end gap-2 md:hidden">
        <VerticalField
          id="board-vertical-mobile"
          verticals={verticals}
          value={verticalId}
          onChange={props.onVertical}
          className="min-w-0 flex-1 [&_button]:h-11"
        />
        <Button
          type="button"
          variant="outline"
          className="h-11 shrink-0"
          onClick={props.onOpenSheet}
        >
          <SlidersHorizontal aria-hidden="true" />
          {activeCount > 0
            ? tList('filtersButtonCount', { count: activeCount })
            : tList('filtersButton')}
        </Button>
      </div>
    </section>
  );
}
