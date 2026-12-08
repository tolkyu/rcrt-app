'use client';

import { Search, SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { Suspense, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type {
  CandidateFilterPatch,
  CandidatePageFilters,
} from '@/lib/candidate-filters';
import {
  CANDIDATE_NAME_MIN,
  CANDIDATE_PHONE_MIN,
  CANDIDATE_SEARCH_MAX,
} from '@/lib/candidate-search';
import type { CandidateSearchInput } from '@/lib/candidate-search-input';
import { loadOrReload } from '@/lib/load-or-reload';
import type { CandidateFilterOptions } from '@/lib/schemas/candidate';
import {
  CandidateFilterFields,
  type CandidateFilterLayout,
} from './candidate-filter-fields';

const loadFilterSheet = () => import('./candidates-filter-sheet');
const preloadFilterSheet = () => {
  loadFilterSheet().catch(() => undefined);
};
const CandidatesFilterSheet = dynamic(() =>
  loadOrReload(loadFilterSheet).then((module) => module.CandidatesFilterSheet),
);

export function CandidatesFilters({
  filters,
  options,
  layout,
  canFilterPool,
  canSearchContacts,
  searchText,
  searchKind,
  onSearchText,
  onChange,
  onApply,
  reset,
}: {
  filters: CandidatePageFilters;
  options: CandidateFilterOptions | undefined;
  layout: CandidateFilterLayout;
  canFilterPool: boolean;
  canSearchContacts: boolean;
  searchText: string;
  searchKind: CandidateSearchInput['kind'];
  onSearchText: (value: string) => void;
  onChange: (patch: CandidateFilterPatch) => void;
  onApply: (filters: CandidatePageFilters) => void;
  reset: ReactNode;
}) {
  const t = useTranslations('candidates.list');
  const [sheetOpen, setSheetOpen] = useState(false);
  const applied = Object.keys(filters).length;
  const blocked = searchKind === 'TOO_SHORT' || searchKind === 'TOO_LONG';
  const hint =
    searchKind === 'TOO_SHORT'
      ? t('searchTooShort', {
          nameMin: CANDIDATE_NAME_MIN,
          phoneMin: CANDIDATE_PHONE_MIN,
        })
      : searchKind === 'TOO_LONG'
        ? t('searchTooLong', { max: CANDIDATE_SEARCH_MAX })
        : canSearchContacts
          ? t('searchHint', {
              nameMin: CANDIDATE_NAME_MIN,
              phoneMin: CANDIDATE_PHONE_MIN,
            })
          : t('searchHintName', { nameMin: CANDIDATE_NAME_MIN });

  return (
    <>
      <FilterBar
        toolbar
        label={t('filtersLabel')}
        footer={
          <div className="mt-1 flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1 md:min-h-8">
            <p
              id="candidates-search-hint"
              className="text-muted-foreground min-h-5 min-w-0 flex-[1_1_12rem] text-sm"
            >
              <span className={blocked ? undefined : 'sr-only'}>{hint}</span>
            </p>
            {reset}
          </div>
        }
      >
        <div className="flex min-w-0 grow basis-full flex-col gap-1 md:[flex-grow:2] md:basis-48">
          <Label htmlFor="candidates-search" className="text-xs">
            {t('searchLabel')}
          </Label>
          <div className="relative">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              id="candidates-search"
              type="search"
              value={searchText}
              maxLength={CANDIDATE_SEARCH_MAX}
              autoComplete="off"
              spellCheck={false}
              placeholder={t(
                canSearchContacts
                  ? 'searchPlaceholder'
                  : 'searchPlaceholderName',
              )}
              aria-describedby="candidates-search-hint"
              onChange={(event) => onSearchText(event.target.value)}
              className="pl-9"
            />
          </div>
        </div>
        <div className="hidden md:contents">
          <CandidateFilterFields
            idPrefix="candidates-filter"
            filters={filters}
            options={options}
            layout={layout}
            canFilterPool={canFilterPool}
            onChange={onChange}
            fieldClassName="w-36"
            poolClassName="min-h-10"
          />
        </div>
        <Button
          variant="outline"
          className="h-11 md:hidden"
          aria-haspopup="dialog"
          onClick={() => setSheetOpen(true)}
          onPointerEnter={preloadFilterSheet}
          onFocus={preloadFilterSheet}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          {applied > 0
            ? t('filtersButtonCount', { count: applied })
            : t('filtersButton')}
        </Button>
      </FilterBar>
      {sheetOpen && (
        <Suspense fallback={null}>
          <CandidatesFilterSheet
            filters={filters}
            options={options}
            layout={layout}
            canFilterPool={canFilterPool}
            onClose={() => setSheetOpen(false)}
            onApply={(next) => {
              onApply(next);
              setSheetOpen(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
