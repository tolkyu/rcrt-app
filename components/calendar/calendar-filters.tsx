'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FilterBar } from '@/components/ui/filter-bar';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { loadOrReload } from '@/lib/load-or-reload';
import { CalendarChunkFailed } from './calendar-chunk-failed';
import { CalendarFilterFields } from './calendar-filter-fields';
import {
  hasFilters,
  type CalendarFilters,
  type Option,
} from './calendar-model';

const CalendarFilterSheet = lazy(() =>
  loadOrReload(() => import('./calendar-filter-sheet')).then((module) => ({
    default: module.CalendarFilterSheet,
  })),
);

export function CalendarFilterControls({
  filters,
  verticals,
  participants,
  onChange,
}: {
  filters: CalendarFilters;
  verticals: readonly Option[];
  participants: readonly Option[];
  onChange: (patch: CalendarFilters) => void;
}) {
  const t = useTranslations('calendar');
  const [open, setOpen] = useState(false);
  const count = [filters.type, filters.vertical, filters.participant].filter(
    Boolean,
  ).length;
  const reset = hasFilters(filters) && (
    <Button
      variant="outline"
      className="h-11 md:h-10"
      onClick={() =>
        onChange({
          type: undefined,
          vertical: undefined,
          participant: undefined,
        })
      }
    >
      {t('reset')}
    </Button>
  );
  return (
    <>
      <div className="max-md:hidden">
        <FilterBar toolbar label={t('filtersButton')} reset={reset}>
          <CalendarFilterFields
            idPrefix="calendar"
            filters={filters}
            verticals={verticals}
            participants={participants}
            onChange={onChange}
            className="w-56"
          />
        </FilterBar>
      </div>
      <div className="mb-3 flex flex-wrap gap-2 md:hidden">
        <Button
          variant="outline"
          className="h-11"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {count ? t('filtersButtonCount', { count }) : t('filtersButton')}
        </Button>
        {reset}
      </div>
      {open && (
        <LoadBoundary fallback={<CalendarChunkFailed />}>
          <Suspense fallback={null}>
            <CalendarFilterSheet
              filters={filters}
              verticals={verticals}
              participants={participants}
              onApply={(next) => {
                onChange(next);
                setOpen(false);
              }}
              onClose={() => setOpen(false)}
            />
          </Suspense>
        </LoadBoundary>
      )}
    </>
  );
}
