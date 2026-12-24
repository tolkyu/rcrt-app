'use client';

import { Phone, Video } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { RowActionsSheet } from '@/components/ui/row-actions-sheet';
import type { RowAction } from '@/components/ui/row-actions-menu';
import { StageChip } from '@/components/ui/stage-chip';
import type { CalendarEventItem } from '@/lib/schemas/calendar';
import { cn } from '@/lib/utils';
import { dayTitle, timeRange } from './calendar-format';
import { endsAt, eventState, isMuted } from './calendar-model';
import { CalendarStateBadge } from './calendar-state-badge';

const KIND_STYLE = {
  SCREENING: {
    stage: 'IN_WORK',
    icon: Phone,
    accent: 'bg-stage-in-work',
    tile: 'bg-stage-in-work-bg text-stage-in-work-fg',
  },
  TL_INTERVIEW: {
    stage: 'TL_INTERVIEW',
    icon: Video,
    accent: 'bg-stage-interview',
    tile: 'bg-stage-interview-bg text-stage-interview-fg',
  },
} as const;

export function CalendarRow({
  event,
  day,
  open,
  actions,
  onOpen,
}: {
  event: CalendarEventItem;
  day: string;
  open: boolean;
  actions: readonly RowAction[];
  onOpen: () => void;
}) {
  const t = useTranslations('calendar');
  const style = KIND_STYLE[event.kind];
  const Icon = style.icon;
  const state = eventState(event);
  const muted = isMuted(state);
  const kindPrefix = `${t(`kind.${event.kind}`)} · `;
  return (
    <li
      data-calendar-event={event.interviewId}
      data-muted={muted || undefined}
      className={cn(
        'border-border flex items-center rounded-lg border',
        muted ? 'bg-surface-subtle text-muted-foreground' : 'bg-surface',
        open && 'ring-brand ring-2',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'my-1.5 ml-1 w-[3px] shrink-0 self-stretch rounded-full',
          style.accent,
        )}
      />
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onOpen}
        className="hover:bg-surface-muted flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm md:grid md:min-h-14 md:grid-cols-[6.5rem_8.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,11rem)]"
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-md md:hidden',
            style.tile,
          )}
        >
          <Icon className="size-4" />
        </span>
        <span className="sr-only">{dayTitle(day)}</span>
        <span className="flex min-w-0 flex-col items-start gap-0.5 md:contents">
          <span className="text-xs tabular-nums md:text-sm">
            {timeRange(event.startsAt, endsAt(event))}
          </span>
          <span className="max-md:hidden">
            <StageChip
              stage={style.stage}
              label={t(`kind.${event.kind}`)}
              className={cn(muted && 'bg-surface-muted text-muted-foreground')}
            />
          </span>
          <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
            <span className="md:hidden">{kindPrefix}</span>
            {event.candidateName}
          </span>
          <span className="text-muted-foreground min-w-0 [overflow-wrap:anywhere] max-md:hidden">
            {event.vacancy.title}
          </span>
          <span className="min-w-0">
            <CalendarStateBadge state={state} />
          </span>
        </span>
      </button>
      <span className="shrink-0 pr-2 md:hidden">
        <RowActionsSheet
          label={t('rowActions', { name: event.candidateName })}
          title={event.candidateName}
          actions={actions}
        />
      </span>
    </li>
  );
}
