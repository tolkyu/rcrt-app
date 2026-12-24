'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { dayNumber, dayTitle, shortWeekday } from './calendar-format';

export function CalendarWeekStrip({
  days,
  selected,
  today,
  onSelect,
}: {
  days: readonly string[];
  selected: string;
  today: string;
  onSelect: (day: string) => void;
}) {
  const t = useTranslations('calendar');
  return (
    <div
      role="group"
      aria-label={t('week')}
      className={cn(
        'mb-4 grid md:hidden',
        days.length > 5 ? '-mx-3 grid-cols-7' : 'grid-cols-5 gap-1',
      )}
    >
      {days.map((day) => (
        <button
          key={day}
          type="button"
          aria-pressed={day === selected}
          aria-current={day === today ? 'date' : undefined}
          onClick={() => onSelect(day)}
          className={cn(
            'flex min-h-14 min-w-11 flex-col items-center justify-center rounded-lg border border-transparent',
            day === today && 'border-brand',
            day === selected
              ? 'bg-primary text-primary-foreground'
              : 'text-foreground hover:bg-surface-muted',
          )}
        >
          <span className="sr-only">{dayTitle(day)}</span>
          <span aria-hidden="true" className="text-xs">
            {shortWeekday(day)}
          </span>
          <span aria-hidden="true" className="text-sm font-semibold">
            {dayNumber(day)}
          </span>
        </button>
      ))}
    </div>
  );
}
