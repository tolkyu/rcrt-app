'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { toolbarTitle } from './calendar-format';
import {
  CALENDAR_VIEWS,
  weekOf,
  type CalendarViewName,
} from './calendar-model';

export function CalendarToolbar({
  title,
  year,
  view,
  onView,
  weekends,
  onToday,
  onStep,
}: {
  title: string;
  year: string;
  view: CalendarViewName;
  onView: (view: CalendarViewName) => void;
  weekends:
    | {
        checked: boolean;
        className: string | undefined;
        onChange: (checked: boolean) => void;
      }
    | undefined;
  onToday: () => void;
  onStep: (direction: -1 | 1) => void;
}) {
  const t = useTranslations('calendar');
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
        {title}
        <span className="max-md:sr-only"> {year}</span>
      </p>
      <SegmentedControl
        aria-label={t('views')}
        className="ml-auto w-72 max-md:hidden"
        value={view}
        options={CALENDAR_VIEWS.map((value) => ({ value, label: t(value) }))}
        onValueChange={(value) => onView(value as CalendarViewName)}
      />
      {weekends && (
        <label
          className={cn(
            'text-foreground flex min-h-11 items-center gap-2 text-sm md:min-h-10',
            weekends.className,
          )}
        >
          <Checkbox
            checked={weekends.checked}
            onCheckedChange={weekends.onChange}
          />
          {t('weekends')}
        </label>
      )}
    </div>
  );
}

const ignore = () => undefined;

export function CalendarToolbarSkeleton({
  date,
  view,
}: {
  date: string;
  view: CalendarViewName | undefined;
}) {
  const shown = view ?? 'week';
  const range = toolbarTitle(date, weekOf(date).days, shown === 'day');
  return (
    <div aria-hidden="true" className="relative">
      <div inert className="invisible">
        <CalendarToolbar
          title={range.text}
          year={range.year}
          view={shown}
          onView={ignore}
          weekends={
            shown === 'week'
              ? {
                  checked: false,
                  className: view ? undefined : 'max-md:hidden',
                  onChange: ignore,
                }
              : undefined
          }
          onToday={ignore}
          onStep={ignore}
        />
      </div>
      <Skeleton className="absolute inset-x-0 top-0 bottom-3 md:max-w-md" />
    </div>
  );
}
