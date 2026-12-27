'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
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
import { dayTitle, rangeTitle } from './calendar-format';
import {
  addDays,
  candidateHref,
  canJoin,
  clampDay,
  eventIdOf,
  eventsByDay,
  filterEvents,
  hasFilters,
  hasWeekendEvents,
  isWeekend,
  navigateCalendar,
  parseCalendarUrl,
  participantOptions,
  stripDays,
  verticalOptions,
  weekOf,
  type CalendarFilters,
  type Option,
} from './calendar-model';
import {
  CalendarBodySkeleton,
  CalendarGridSkeleton,
  CalendarListSkeleton,
  GRID_HEIGHT,
} from './calendar-skeleton';
import { CalendarToolbar } from './calendar-toolbar';
import { CalendarWeekStrip } from './calendar-week-strip';
import { useCalendarGrants } from './use-calendar-grants';
import { useCalendarScreen } from './use-calendar-screen';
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

const CalendarDockedPanel = lazy(() =>
  loadOrReload(loadPanel).then((module) => ({
    default: module.CalendarDockedPanel,
  })),
);
const CalendarGrid = dynamic(
  () =>
    loadOrReload(() => import('./calendar-grid')).then(
      (module) => module.CalendarGrid,
    ),
  { loading: () => <CalendarGridSkeleton /> },
);

const CalendarList = dynamic(
  () =>
    loadOrReload(() => import('./calendar-list')).then(
      (module) => module.CalendarList,
    ),
  { loading: () => <CalendarListSkeleton /> },
);

function useFilteredDays(
  items: readonly CalendarEventItem[],
  type: CalendarFilters['type'],
  vertical: string | undefined,
  participant: string | undefined,
) {
  return useMemo(
    () => eventsByDay(filterEvents(items, { type, vertical, participant })),
    [items, type, vertical, participant],
  );
}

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
  const inPeriod = participantOptions(items);
  const verticalChoices = verticalOptions(verticals, items);
  const [remembered, setRemembered] = useState<Option | null>(null);
  const present = inPeriod.find((person) => person.id === url.participant);
  if (present && present.name !== remembered?.name) setRemembered(present);
  const participants =
    !present && remembered && remembered.id === url.participant
      ? [...inPeriod, remembered]
      : inPeriod;
  const known = (options: readonly Option[], id: string | undefined) =>
    options.some((option) => option.id === id) ? id : undefined;
  const filters = {
    type: url.type,
    vertical: known(verticalChoices, url.vertical),
    participant: known(participants, url.participant),
  };
  const byDay = useFilteredDays(
    items,
    filters.type,
    filters.vertical,
    filters.participant,
  );

  const { hydrated, mobile, wide } = useCalendarScreen();
  const auto = !url.view;
  const view = url.view ?? (hydrated && mobile ? 'list' : 'week');
  const showList = auto ? !hydrated || mobile : view === 'list';
  const showGrid = auto ? !hydrated || !mobile : view !== 'list';
  const single = view === 'day';
  const forcedWeekends = hasWeekendEvents(week.days, byDay);
  const weekends = forcedWeekends || Boolean(url.weekends);
  const gridDays = single
    ? [selected]
    : week.days.filter((day) => weekends || !isWeekend(day));
  const docked = hydrated && wide && showGrid;

  const now = useNow();
  useDayChange(now);
  const ics = useIcsDownload();
  const clearDownload = ics.clear;
  useEffect(() => clearDownload(), [url.event, week.from, clearDownload]);
  const active = items.find((item) => eventIdOf(item) === url.event);
  const activeId = active && eventIdOf(active);
  usePanelFocus(activeId, url.event);
  const download = (event: CalendarEventItem) =>
    void ics.download(
      eventIdOf(event),
      event.kind === 'POLYGRAPH' ? 'polygraphs' : 'interviews',
    );
  const open = useCallback((event: string) => navigateCalendar({ event }), []);
  const showDay = useCallback(
    (date: string) => navigateCalendar({ view: 'day', date }, 'pushState'),
    [],
  );
  const goTo = (date: string | undefined) =>
    navigateCalendar({ date, event: undefined });
  const close = useCallback(() => navigateCalendar({ event: undefined }), []);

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
      onSelect: () => download(event),
    },
    {
      id: 'card',
      label: t('panel.openCard'),
      onSelect: () => router.push(candidateHref(event)),
    },
  ];

  const filtered = hasFilters(filters) && items.length > 0;
  const emptyGrid = single ? t('emptyDay') : t('emptyWeek');
  const panelProps = active && {
    event: active,
    day: kyivDate(new Date(active.startsAt)),
    now,
    busy: ics.busyId === activeId,
    failed: ics.failedId === activeId,
    onDownload: () => download(active),
    onClose: close,
  };
  const only = (className: string) => (auto ? className : undefined);

  let body;
  if (data)
    body = (
      <>
        {showList && (
          <div className={only('md:hidden')}>
            <LoadBoundary fallback={<CalendarChunkFailed />}>
              <CalendarList
                days={week.days}
                byDay={byDay}
                selected={selected}
                openId={activeId}
                filtered={filtered}
                actionsOf={actionsOf}
                onOpen={open}
              />
            </LoadBoundary>
          </div>
        )}
        {showGrid && (
          <div className={only('max-md:hidden')}>
            <LoadBoundary fallback={<CalendarChunkFailed />}>
              <CalendarGrid
                days={gridDays}
                byDay={byDay}
                single={single}
                today={today}
                focusDay={selected}
                now={hydrated ? now : undefined}
                openId={activeId}
                dialog={!docked}
                emptyText={filtered ? t('emptyFiltered') : emptyGrid}
                onOpen={open}
                onClose={close}
                onShowDay={showDay}
              />
            </LoadBoundary>
          </div>
        )}
      </>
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
        <CalendarBodySkeleton view={url.view} />
      </div>
    );

  const range = single
    ? {
        text: dayTitle(selected).slice(0, -5),
        year: selected.slice(0, 4),
      }
    : rangeTitle(week.days[0]!, week.days[6]!);
  const step = single ? 1 : 7;
  const other = view === 'week' ? 'list' : 'week';

  return (
    <>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <Button
            variant="outline"
            size="icon"
            className="-my-2 size-11 md:hidden"
            aria-label={t(other)}
            onClick={() => navigateCalendar({ view: other })}
          >
            <ArrowLeftRight aria-hidden="true" />
          </Button>
        }
      />
      <CalendarToolbar
        title={range.text}
        year={range.year}
        view={url.view ?? 'week'}
        onView={(next) => navigateCalendar({ view: next, event: undefined })}
        weekends={
          view === 'week' && !forcedWeekends
            ? {
                checked: weekends,
                className: only('max-md:hidden'),
                onChange: (on) =>
                  navigateCalendar({ weekends: on ? '1' : undefined }),
              }
            : undefined
        }
        onToday={() => goTo(undefined)}
        onStep={(direction) =>
          goTo(clampDay(addDays(selected, direction * step)))
        }
      />
      <CalendarFilterControls
        filters={filters}
        verticals={verticalChoices}
        participants={participants}
        onChange={(patch) => navigateCalendar({ ...patch, event: undefined })}
      />
      {(auto || view !== 'week') && (
        <>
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
        </>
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
      {hydrated && !docked && panelProps && (
        <LoadBoundary
          key={eventIdOf(panelProps.event)}
          fallback={<CalendarChunkFailed />}
        >
          <Suspense fallback={null}>
            <CalendarEventPanel {...panelProps} />
          </Suspense>
        </LoadBoundary>
      )}
      <div
        className={cn(
          showGrid &&
            'xl:grid xl:grid-cols-[minmax(0,1fr)_22.5rem] xl:items-start xl:gap-4',
        )}
      >
        <div className="min-w-0" aria-busy={query.isFetching}>
          {body}
        </div>
        {showGrid && (
          <aside
            className={cn(
              'border-border bg-surface mb-4 overflow-y-auto rounded-lg border max-xl:hidden',
              GRID_HEIGHT,
            )}
          >
            {docked && panelProps ? (
              <LoadBoundary
                key={eventIdOf(panelProps.event)}
                fallback={<CalendarChunkFailed />}
              >
                <Suspense fallback={<Skeleton className="size-full" />}>
                  <CalendarDockedPanel {...panelProps} />
                </Suspense>
              </LoadBoundary>
            ) : !hydrated && url.event ? (
              <Skeleton className="size-full" />
            ) : (
              <p className="text-muted-foreground flex h-full items-center justify-center p-5 text-center text-sm">
                {t('panel.empty')}
              </p>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
