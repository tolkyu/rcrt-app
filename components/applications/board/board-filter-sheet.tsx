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
  MineField,
  VacancyField,
  type VacancyChoice,
} from './board-filter-fields';

export default function BoardFilterSheet({
  verticalId,
  vacancy,
  mine,
  canMine,
  onApply,
  onClose,
}: {
  verticalId: string;
  vacancy: VacancyChoice | null;
  mine: boolean;
  canMine: boolean;
  onApply: (next: { vacancy: VacancyChoice | null; mine: boolean }) => void;
  onClose: () => void;
}) {
  const t = useTranslations('candidates.list');
  const tCommon = useTranslations('common');
  const [draft, setDraft] = useState({ vacancy, mine });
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
          <VacancyField
            id="board-sheet-vacancy"
            verticalId={verticalId}
            value={draft.vacancy}
            onChange={(choice) =>
              setDraft((current) => ({ ...current, vacancy: choice }))
            }
          />
          {canMine && (
            <MineField
              id="board-sheet-mine"
              checked={draft.mine}
              onChange={(checked) =>
                setDraft((current) => ({ ...current, mine: checked }))
              }
              className="min-h-11"
            />
          )}
        </div>
        <div className="border-border flex shrink-0 flex-col gap-2 border-t bg-inherit p-4 [&>button]:h-12">
          <Button
            variant="outline"
            onClick={() => setDraft({ vacancy: null, mine: false })}
          >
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
