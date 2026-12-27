'use client';

import { useTranslations } from 'next-intl';
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { kyivDate } from '@/lib/kyiv-date';
import type { CalendarEventItem } from '@/lib/schemas/calendar';
import { cn } from '@/lib/utils';
import {
  clockTime,
  dayNumber,
  dayAndMonth,
  dayTitle,
  shortWeekday,
  timeRange,
} from './calendar-format';
import {
  FIRST_HOUR,
  gridHours,
  layoutDay,
  nextBlockId,
  wallMinutes,
  type GridBlock,
} from './calendar-grid-model';
import { KIND_STYLE } from './calendar-kind';
import { endsAt, eventIdOf, eventState, isMuted } from './calendar-model';
import { GRID_HEIGHT } from './calendar-skeleton';

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

const position = (block: GridBlock, first: number) => ({
  top: block.top - first * 60,
  height: block.end - block.top,
  left: `${(block.column * 100) / block.columns}%`,
  width: `${100 / block.columns}%`,
});

function BlockText({
  event,
  height,
  wide,
  narrow,
}: {
  event: CalendarEventItem;
  height: number;
  wide: boolean;
  narrow: boolean;
}) {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const Icon = KIND_STYLE[event.kind].icon;
  const state = eventState(event);
  const time = timeRange(event.startsAt, endsAt(event));
  const stateText = state && t(`state.${state}`);
  const line = 'block w-full truncate';
  const icon = <Icon aria-hidden="true" className="mr-1 inline size-3" />;
  if (narrow)
    return (
      <>
        <span className={cn(line, 'tabular-nums')}>
          {clockTime(event.startsAt)}
        </span>
        {height >= 45 && <span className={line}>{event.candidateName}</span>}
        {height >= 60 && stateText && <span className={line}>{stateText}</span>}
      </>
    );
  if (height < 45)
    return (
      <span className={line}>
        {icon}
        {clockTime(event.startsAt)} {event.candidateName}
      </span>
    );
  if (wide)
    return (
      <>
        <span className={line}>
          {icon}
          {[time, t(`kindFull.${event.kind}`), stateText]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span className={cn(line, 'text-sm font-semibold')}>
          {[event.candidateName, event.vacancy.title].join(' · ')}
        </span>
        {height >= 60 && (
          <span className={line}>
            {event.participants
              .map((person) =>
                person.role
                  ? `${person.name} (${tCommon(`roles.${person.role}`)})`
                  : person.name,
              )
              .join(', ')}
          </span>
        )}
      </>
    );
  return (
    <>
      <span className={cn(line, 'tabular-nums')}>
        {icon}
        {time}
      </span>
      {height >= 72 && (
        <span className={cn(line, 'text-sm font-semibold')}>
          {t(`kind.${event.kind}`)}
        </span>
      )}
      <span className={line}>{event.candidateName}</span>
      {height >= 72 && (height >= 96 || !stateText) && (
        <span className={line}>{event.vacancy.title}</span>
      )}
      {height >= 60 && stateText && <span className={line}>{stateText}</span>}
    </>
  );
}

const GridItem = memo(function GridItem({
  block,
  day,
  first,
  single,
  dialog,
  tabStop,
  open,
  onFocus,
  onKeyDown,
  onOpen,
  onShowDay,
}: {
  block: GridBlock;
  day: string;
  first: number;
  single: boolean;
  dialog: boolean;
  tabStop: boolean;
  open: boolean;
  onFocus: (id: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onOpen: (eventId: string) => void;
  onShowDay: (day: string) => void;
}) {
  const t = useTranslations('calendar');
  const { event } = block;
  const common = {
    type: 'button' as const,
    'data-block': block.id,
    tabIndex: tabStop ? 0 : -1,
    onFocus: () => onFocus(block.id),
    onKeyDown,
  };
  const box =
    'flex size-full min-h-6 [scroll-margin:3rem_0_0_4rem] flex-col items-start justify-start overflow-hidden rounded-md text-left text-xs leading-4 pointer-coarse:min-h-11';
  const more = `+${block.hidden}`;
  if (!event)
    return (
      <li className="absolute p-px" style={position(block, first)}>
        <button
          {...common}
          aria-label={t('moreName', {
            count: block.hidden!,
            day: dayAndMonth(day),
          })}
          className={cn(
            box,
            'border-border bg-surface-muted text-link items-center border pt-1 text-sm font-semibold',
          )}
          onClick={() => onShowDay(day)}
        >
          {more}
        </button>
      </li>
    );
  const style = KIND_STYLE[event.kind];
  const state = eventState(event);
  const muted = isMuted(state);
  const narrow = !single && block.columns > 2;
  const name = [
    dayTitle(day),
    timeRange(event.startsAt, endsAt(event)),
    t(`kindFull.${event.kind}`),
    event.candidateName,
    state && t(`state.${state}`),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li className="absolute p-px" style={position(block, first)}>
      <button
        {...common}
        data-calendar-event={eventIdOf(event)}
        data-muted={muted || undefined}
        aria-current={open || undefined}
        aria-haspopup={dialog ? 'dialog' : undefined}
        title={event.candidateName}
        className={cn(
          box,
          'relative py-0.5',
          narrow ? 'pl-2' : 'pr-1 pl-2.5',
          state === 'pending' && 'pr-4',
          muted ? 'bg-surface-subtle text-muted-foreground' : style.tile,
          open && 'ring-brand ring-2',
        )}
        onClick={() => onOpen(eventIdOf(event))}
      >
        <span className="sr-only">{name}</span>
        <span
          aria-hidden="true"
          className={cn(
            'absolute inset-y-1 left-1 w-[3px] rounded-full',
            style.accent,
          )}
        />
        <span aria-hidden="true" className="w-full min-w-0">
          <BlockText
            event={event}
            height={block.end - block.top}
            wide={single}
            narrow={narrow}
          />
        </span>
        {state === 'pending' && (
          <span
            aria-hidden="true"
            className="bg-error absolute top-1 right-1 size-2 rounded-full"
          />
        )}
      </button>
    </li>
  );
});

export function CalendarGrid({
  days,
  byDay,
  single,
  today,
  focusDay,
  now,
  openId,
  dialog,
  emptyText,
  onOpen,
  onClose,
  onShowDay,
}: {
  days: readonly string[];
  byDay: ReadonlyMap<string, readonly CalendarEventItem[]>;
  single: boolean;
  today: string;
  focusDay: string;
  now: number | undefined;
  openId: string | undefined;
  dialog: boolean;
  emptyText: string;
  onOpen: (eventId: string) => void;
  onClose: () => void;
  onShowDay: (day: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string>();
  const period = days.join();
  const columns = useMemo(
    () =>
      period
        .split(',')
        .map((day) => layoutDay(day, byDay.get(day) ?? [], !single)),
    [period, byDay, single],
  );
  const { first, last } = gridHours(columns);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const all = columns.flat();
  const tabStop = (
    all.find((block) => block.id === focused) ??
    all.find((block) => block.id === openId) ??
    all[0]
  )?.id;
  const tracks = columns
    .map((day) => {
      const widest = Math.max(1, ...day.map((block) => block.columns));
      if (single) return `minmax(${Math.max(9, widest * 3)}rem, 1fr)`;
      return `minmax(${widest > 2 ? 10 : 8}rem, 1fr)`;
    })
    .join(' ');
  const height = (last - first) * 60;
  const clock = now === undefined ? undefined : wallMinutes(now) - first * 60;
  const nowShown =
    clock !== undefined &&
    clock >= 0 &&
    clock <= height &&
    days.includes(kyivDate(new Date(now!)));
  const view = `${period}|${focusDay}`;
  const shown = useRef<{ view: string; first: number }>(null);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const last = shown.current;
    shown.current = { view, first };
    if (last?.view === view) {
      node.scrollTop += (last.first - first) * 60;
      return;
    }
    node.scrollTop = (FIRST_HOUR - first) * 60;
    const header = node.querySelector<HTMLElement>(`[data-day="${focusDay}"]`);
    node.scrollLeft = 0;
    if (header && header.offsetLeft + header.offsetWidth > node.clientWidth)
      node.scrollLeft =
        header.offsetLeft -
        header.parentElement!.firstElementChild!.clientWidth;
  }, [view, first, focusDay]);
  const covered = (hour: number) =>
    nowShown &&
    clock! > (hour - first) * 60 - 10 &&
    clock! < (hour - first) * 60 + 26;

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'Escape' && openId) return onClose();
      const id = event.currentTarget.dataset.block;
      if (!id || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!/^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(event.key)) return;
      event.preventDefault();
      const next = nextBlockId(columns, id, event.key);
      if (next)
        scroller.current
          ?.querySelector<HTMLElement>(`[data-block="${next}"]`)
          ?.focus();
    },
    [columns, openId, onClose],
  );

  return (
    <div className="relative mb-4">
      <div
        ref={scroller}
        className={cn(
          'border-border bg-surface relative overflow-auto rounded-lg border',
          GRID_HEIGHT,
        )}
      >
        <div
          className="grid min-w-fit"
          style={{
            gridTemplateColumns: `3.5rem ${tracks}`,
          }}
        >
          <div
            aria-hidden="true"
            className="bg-surface border-border sticky top-0 left-0 z-30 border-b"
          />
          {days.map((day) => (
            <div
              key={day}
              aria-hidden="true"
              data-day={day}
              className={cn(
                'border-border sticky top-0 z-20 border-b border-l py-2 text-center text-sm font-medium',
                day === today
                  ? 'bg-primary-subtle text-link'
                  : 'bg-surface text-foreground',
              )}
            >
              {single
                ? dayTitle(day)
                : `${shortWeekday(day)} ${dayNumber(day)}`}
            </div>
          ))}
          <div
            aria-hidden="true"
            className="bg-surface sticky left-0 z-10"
            style={{ height }}
          >
            {hours.map((hour) => (
              <div
                key={hour}
                className="text-muted-foreground border-border h-[60px] border-t px-2 text-xs tabular-nums"
              >
                <span className={cn(covered(hour) && 'invisible')}>
                  {hourLabel(hour)}
                </span>
              </div>
            ))}
            {nowShown && (
              <span
                className="bg-now-line text-surface absolute left-1 -translate-y-1/2 rounded px-1 text-xs tabular-nums"
                style={{ top: clock }}
              >
                {clockTime(now!)}
              </span>
            )}
          </div>
          {days.map((day, index) => (
            <div
              key={day}
              className="border-border relative border-l"
              style={{ height }}
            >
              {hours.map((hour) => (
                <div
                  key={hour}
                  aria-hidden="true"
                  className="border-border h-[60px] border-t"
                />
              ))}
              {nowShown && (
                <div
                  aria-hidden="true"
                  data-now-line=""
                  className="bg-now-line pointer-events-none absolute inset-x-0 z-[5] h-0.5"
                  style={{ top: clock }}
                />
              )}
              <ul aria-label={dayTitle(day)}>
                {columns[index]!.map((block) => (
                  <GridItem
                    key={block.id}
                    block={block}
                    day={day}
                    first={first}
                    single={single}
                    dialog={dialog}
                    tabStop={block.id === tabStop}
                    open={
                      block.event !== undefined &&
                      eventIdOf(block.event) === openId
                    }
                    onFocus={setFocused}
                    onKeyDown={onKeyDown}
                    onOpen={onOpen}
                    onShowDay={onShowDay}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      {all.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <span className="bg-surface text-muted-foreground border-border rounded-lg border px-4 py-2 text-center text-sm">
            {emptyText}
          </span>
        </p>
      )}
    </div>
  );
}
