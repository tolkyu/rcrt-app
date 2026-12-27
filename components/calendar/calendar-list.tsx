'use client';

import { CalendarDays, SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { RowAction } from '@/components/ui/row-actions-menu';
import { EmptyState } from '@/components/states/empty-state';
import type { CalendarEventItem } from '@/lib/schemas/calendar';
import { cn } from '@/lib/utils';
import { dayTitle } from './calendar-format';
import { eventIdOf } from './calendar-model';
import { CalendarRow } from './calendar-row';

export function CalendarList({
  days,
  byDay,
  selected,
  openId,
  filtered,
  actionsOf,
  onOpen,
}: {
  days: readonly string[];
  byDay: ReadonlyMap<string, readonly CalendarEventItem[]>;
  selected: string;
  openId: string | undefined;
  filtered: boolean;
  actionsOf: (event: CalendarEventItem) => readonly RowAction[];
  onOpen: (eventId: string) => void;
}) {
  const t = useTranslations('calendar');
  if (byDay.size === 0)
    return filtered ? (
      <EmptyState icon={SearchX} title={t('emptyFiltered')} />
    ) : (
      <>
        <EmptyState
          icon={CalendarDays}
          title={t('emptyWeek')}
          className="max-md:hidden"
        />
        <EmptyState
          icon={CalendarDays}
          title={t('emptyDay')}
          className="md:hidden"
        />
      </>
    );
  return (
    <div className="flex flex-col md:gap-5">
      {days.map((day) => {
        const events = byDay.get(day) ?? [];
        const current = day === selected;
        if (!events.length && !current) return null;
        const headingId = `calendar-day-${day}`;
        return (
          <section
            key={day}
            aria-labelledby={headingId}
            className={cn(
              !current && 'max-md:hidden',
              !events.length && 'md:hidden',
            )}
          >
            <h2
              id={headingId}
              className="text-foreground mb-2 text-sm font-semibold"
            >
              {dayTitle(day)}
            </h2>
            {events.length ? (
              <ul className="flex flex-col gap-2">
                {events.map((event) => (
                  <CalendarRow
                    key={eventIdOf(event)}
                    event={event}
                    day={day}
                    open={eventIdOf(event) === openId}
                    actions={actionsOf(event)}
                    onOpen={() => onOpen(eventIdOf(event))}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState icon={CalendarDays} title={t('emptyDay')} />
            )}
          </section>
        );
      })}
    </div>
  );
}
