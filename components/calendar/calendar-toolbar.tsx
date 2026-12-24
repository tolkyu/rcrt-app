'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { rangeTitle } from './calendar-format';

export function CalendarToolbar({
  from,
  to,
  onToday,
  onStep,
}: {
  from: string;
  to: string;
  onToday: () => void;
  onStep: (direction: -1 | 1) => void;
}) {
  const t = useTranslations('calendar');
  const range = rangeTitle(from, to);
  return (
    <div
      data-calendar-toolbar=""
      className="mb-3 flex flex-wrap items-center gap-2"
    >
      <Button variant="outline" className="h-11 md:h-10" onClick={onToday}>
        {t('today')}
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="size-11 md:size-10"
        aria-label={t('previous')}
        onClick={() => onStep(-1)}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="size-11 md:size-10"
        aria-label={t('next')}
        onClick={() => onStep(1)}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
      <p role="status" className="text-foreground text-base font-semibold">
        {range.text}
        <span className="max-md:sr-only"> {range.year}</span>
      </p>
    </div>
  );
}
