'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  withCandidateFilters,
  type CandidatePageFilters,
} from '@/lib/candidate-filters';
import type { CandidateFilterOptions } from '@/lib/schemas/candidate';
import {
  CandidateFilterFields,
  type CandidateFilterLayout,
} from './candidate-filter-fields';

export function CandidatesFilterSheet({
  filters,
  options,
  layout,
  canFilterPool,
  onApply,
  onClose,
}: {
  filters: CandidatePageFilters;
  options: CandidateFilterOptions | undefined;
  layout: CandidateFilterLayout;
  canFilterPool: boolean;
  onApply: (filters: CandidatePageFilters) => void;
  onClose: () => void;
}) {
  const t = useTranslations('candidates.list');
  const tCommon = useTranslations('common');
  const [draft, setDraft] = useState(filters);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        closeLabel={tCommon('close')}
        className="gap-0 overflow-hidden"
      >
        <div className="px-5 py-4 pr-14">
          <SheetTitle>{t('filtersSheet.title')}</SheetTitle>
          <SheetDescription className="sr-only">
            {t('filtersSheet.description')}
          </SheetDescription>
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-4">
          <CandidateFilterFields
            idPrefix="candidates-sheet"
            filters={draft}
            options={options}
            layout={layout}
            canFilterPool={canFilterPool}
            onChange={(patch) =>
              setDraft((current) => withCandidateFilters(current, patch))
            }
            poolClassName="min-h-11"
          />
        </div>
        <div className="border-border flex shrink-0 flex-col gap-2 border-t bg-inherit p-4 [&>button]:h-12">
          <Button variant="outline" onClick={() => setDraft({})}>
            {t('filtersSheet.reset')}
          </Button>
          <Button onClick={() => onApply(draft)}>
            {t('filtersSheet.apply')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
