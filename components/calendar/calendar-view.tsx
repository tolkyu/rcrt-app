'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type { RowAction } from '@/components/ui/row-actions-menu';
import { denialOf } from '@/lib/access-denial';
import { kyivDate } from '@/lib/kyiv-date';
import { loadOrReload } from '@/lib/load-or-reload';
import { calendarQuery } from '@/lib/queries/calendar';
import { queryKeys } from '@/lib/query-keys';
import type { CalendarEventItem } from '@/lib/schemas/calendar';
import { CalendarChunkFailed } from './calendar-chunk-failed';
import { CalendarFilterControls } from './calendar-filters';
import { CalendarList } from './calendar-list';
import {
  addDays,
  candidateHref,
  canJoin,
  clampDay,
  eventsByDay,
  filterEvents,
  hasFilters,
  navigateCalendar,
  parseCalendarUrl,
  participantOptions,
  stripDays,
  verticalOptions,
  weekOf,
  type Option,
} from './calendar-model';
import { CalendarListSkeleton } from './calendar-skeleton';
import { CalendarToolbar } from './calendar-toolbar';
import { CalendarWeekStrip } from './calendar-week-strip';
import { useCalendarGrants } from './use-calendar-grants';
import { useDayChange } from './use-day-change';
import { useIcsDownload } from './use-ics-download';
import { useNow } from './use-now';
import { usePanelFocus } from './use-panel-focus';

const loadPanel = () => import('./calendar-event-panel');
const CalendarEventPanel = lazy(() =>
  loadOrReload(loadPanel).then((module) => ({
    default: module.CalendarEventPanel,
  })),
);

export function CalendarView({
  today,
  stamp,
  verticals,
}: {
  today: string;
  stamp: string;
  verticals: readonly Option[];
}) {
  const t = useTranslations('calendar');
  const tStates = useTranslations('states');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const searchKey = params.toString();
  const url = useMemo(() => {
    const search = new URLSearchParams(searchKey);
    return parseCalendarUrl((name) => search.get(name));
  }, [searchKey]);
  const selected = url.date ?? today;
  const week = weekOf(selected);
  useCalendarGrants(stamp);
  const query = useQuery(calendarQuery(week.from, week.to));
  const denied = denialOf(query.error);
  const data = denied ? undefined : query.data;
  useEffect(() => {
    if (!denied?.code) return;
    queryClient.removeQueries({
      queryKey: queryKeys.calendarAll(),
      type: 'inactive',
    });
    router.refresh();
  }, [denied?.code, queryClient, router]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const participants = participantOptions(items);
  const verticalChoices = verticalOptions(verticals, items);
  const [remembered, setRemembered] = useState<Option | null>(null);
  const present = participants.find((person) => person.id === url.participant);
  if (present && present.name !== remembered?.name) setRemembered(present);
  if (!present && remembered && remembered.id === url.participant)
    participants.push(remembered);
  const known = (options: readonly Option[], id: string | undefined) =>
    options.some((option) => option.id === id) ? id : undefined;
  const filters = {
    type: url.type,
    vertical: known(verticalChoices, url.vertical),
    participant: known(participants, url.participant),
  };
  const byDay = eventsByDay(filterEvents(items, filters));

  const now = useNow();
  useDayChange(now);
  const ics = useIcsDownload();
  const clearDownload = ics.clear;
  useEffect(() => clearDownload(), [url.event, week.from, clearDownload]);
  const active = items.find((item) => item.interviewId === url.event);
  usePanelFocus(active?.interviewId, url.event);
  const open = (event: string) => navigateCalendar({ event });
  const goTo = (date: string | undefined) =>
    navigateCalendar({ date, event: undefined });

  const actionsOf = (event: CalendarEventItem): RowAction[] => [
    ...(event.meetUrl && canJoin(event, now)
      ? [
          {
            id: 'join',
            label: t('panel.join'),
            onSelect: () => {
              window.open(event.meetUrl!, '_blank', 'noopener,noreferrer');
            },
          },
        ]
      : []),
    {
      id: 'ics',
      label: t('panel.addToCalendar'),
      onSelect: () => void ics.download(event.interviewId),
    },
    {
      id: 'card',
      label: t('panel.openCard'),
      onSelect: () => router.push(candidateHref(event)),
    },
  ];

  let body;
  if (data)
    body = (
      <CalendarList
        days={week.days}
        byDay={byDay}
        selected={selected}
        openId={active?.interviewId}
        filtered={hasFilters(filters) && items.length > 0}
        actionsOf={actionsOf}
        onOpen={open}
      />
    );
  else if (query.isError)
    body = (
      <SectionError
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
        description=""
      />
    );
  else
    body = (
      <div role="status">
        <span className="sr-only">{tStates('loading')}</span>
        <CalendarListSkeleton />
      </div>
    );

  return (
    <>
      <PageHeader title={t('title')} />
      <CalendarToolbar
        from={week.days[0]!}
        to={week.days[6]!}
        onToday={() => goTo(undefined)}
        onStep={(direction) => goTo(clampDay(addDays(selected, direction * 7)))}
      />
      <CalendarFilterControls
        filters={filters}
        verticals={verticalChoices}
        participants={participants}
        onChange={(patch) => navigateCalendar({ ...patch, event: undefined })}
      />
      {data || query.isError ? (
        <CalendarWeekStrip
          days={stripDays(week.days, eventsByDay(items), selected, today)}
          selected={selected}
          today={today}
          onSelect={goTo}
        />
      ) : (
        <Skeleton className="mb-4 h-14 w-full md:hidden" />
      )}
      {data && query.isError && (
        <div
          role="alert"
          className="bg-warning-subtle text-warning-text mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm"
        >
          <span>{tStates('errorTitle')}</span>
          <Button
            variant="outline"
            className="h-11"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {tCommon('retry')}
          </Button>
        </div>
      )}
      {data?.truncated && (
        <p
          role="status"
          className="bg-warning-subtle text-warning-text mb-3 rounded-lg px-3 py-2 text-sm"
        >
          {t('truncated')}
        </p>
      )}
      {ics.failedId && !active && (
        <p role="alert" className="text-error-text mb-3 text-sm">
          {t('downloadFailed')}
        </p>
      )}
      {active && (
        <LoadBoundary
          key={active.interviewId}
          fallback={<CalendarChunkFailed />}
        >
          <Suspense fallback={null}>
            <CalendarEventPanel
              event={active}
              day={kyivDate(new Date(active.startsAt))}
              now={now}
              busy={ics.busyId === active.interviewId}
              failed={ics.failedId === active.interviewId}
              onDownload={() => void ics.download(active.interviewId)}
              onClose={() => navigateCalendar({ event: undefined })}
            />
          </Suspense>
        </LoadBoundary>
      )}
      <div aria-busy={query.isFetching}>{body}</div>
    </>
  );
}
