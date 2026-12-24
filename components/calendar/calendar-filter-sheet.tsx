'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { CalendarFilterFields } from './calendar-filter-fields';
import type { CalendarFilters, Option } from './calendar-model';

const NONE: CalendarFilters = {
  type: undefined,
  vertical: undefined,
  participant: undefined,
};

export function CalendarFilterSheet({
  filters,
  verticals,
  participants,
  onApply,
  onClose,
}: {
  filters: CalendarFilters;
  verticals: readonly Option[];
  participants: readonly Option[];
  onApply: (filters: CalendarFilters) => void;
  onClose: () => void;
}) {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const [draft, setDraft] = useState(filters);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        closeLabel={tCommon('close')}
        aria-describedby={undefined}
        className="gap-0 overflow-hidden"
      >
        <SheetTitle className="px-5 py-4 pr-14">
          {t('filtersButton')}
        </SheetTitle>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-4">
          <CalendarFilterFields
            idPrefix="calendar-sheet"
            filters={draft}
            verticals={verticals}
            participants={participants}
            onChange={(patch) =>
              setDraft((current) => ({ ...current, ...patch }))
            }
          />
        </div>
        <div className="border-border flex shrink-0 flex-col gap-2 border-t bg-inherit p-4 [&>button]:h-12">
          <Button variant="outline" onClick={() => setDraft(NONE)}>
            {t('reset')}
          </Button>
          <Button onClick={() => onApply(draft)}>{t('apply')}</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
