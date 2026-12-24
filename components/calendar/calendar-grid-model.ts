import type { CalendarEventItem } from '@/lib/schemas/calendar';
import { clockTime } from './calendar-format';
import { endsAt } from './calendar-model';
import { kyivDate } from '@/lib/kyiv-date';

export const FIRST_HOUR = 8;
export const LAST_HOUR = 20;
export const MIN_FOOTPRINT = 45;
const DAY_MINUTES = 1440;
const MAX_COLUMNS = 3;

export interface GridBlock {
  readonly id: string;
  readonly top: number;
  readonly end: number;
  readonly column: number;
  readonly columns: number;
  readonly event?: CalendarEventItem;
  readonly hidden?: number;
}

export const wallMinutes = (instant: number | string) => {
  const [hours, minutes] = clockTime(instant).split(':').map(Number);
  return hours! * 60 + minutes!;
};

function span(event: CalendarEventItem) {
  const start = Date.parse(event.startsAt);
  const end = endsAt(event);
  const top = wallMinutes(start);
  if (kyivDate(new Date(end)) !== kyivDate(new Date(start)))
    return { top, end: DAY_MINUTES };
  const wall = wallMinutes(end);
  return {
    top,
    end: wall > top ? wall : Math.min(DAY_MINUTES, top + event.durationMinutes),
  };
}

interface Placed {
  event: CalendarEventItem;
  top: number;
  end: number;
  column: number;
}

const footprint = (item: { top: number; end: number }) =>
  Math.max(item.end, item.top + MIN_FOOTPRINT);

function clusterBlocks(
  cluster: readonly Placed[],
  columns: number,
  collapse: boolean,
  id: string,
): GridBlock[] {
  const crowded = collapse && columns > MAX_COLUMNS;
  const shownColumns = crowded ? MAX_COLUMNS : columns;
  const shown = crowded
    ? cluster.filter((item) => item.column < MAX_COLUMNS - 1)
    : cluster;
  const blocks: GridBlock[] = shown.map((item) => ({
    ...item,
    id: item.event.interviewId,
    columns: shownColumns,
  }));
  if (!crowded) return blocks;
  const rest = cluster.filter((item) => item.column >= MAX_COLUMNS - 1);
  blocks.push({
    id,
    top: Math.min(...rest.map((item) => item.top)),
    end: Math.max(...rest.map(footprint)),
    column: MAX_COLUMNS - 1,
    columns: MAX_COLUMNS,
    hidden: rest.length,
  });
  return blocks;
}

/** Overlaps share the day width; in the week a fourth column collapses into `+n` so blocks stay readable. */
export function layoutDay(
  day: string,
  events: readonly CalendarEventItem[],
  collapse: boolean,
): GridBlock[] {
  const sorted = events
    .map((event) => ({ event, ...span(event) }))
    .sort(
      (a, b) =>
        a.top - b.top ||
        a.event.candidateName.localeCompare(b.event.candidateName, 'uk'),
    );
  const blocks: GridBlock[] = [];
  let cluster: Placed[] = [];
  let ends: number[] = [];
  let clusterEnd = 0;
  const flush = () => {
    if (cluster.length)
      blocks.push(
        ...clusterBlocks(
          cluster,
          ends.length,
          collapse,
          `more:${day}:${blocks.length}`,
        ),
      );
    cluster = [];
    ends = [];
  };
  for (const item of sorted) {
    if (item.top >= clusterEnd) flush();
    const free = ends.findIndex((end) => end <= item.top);
    const column = free === -1 ? ends.length : free;
    ends[column] = footprint(item);
    clusterEnd = Math.max(clusterEnd, ends[column]!);
    cluster.push({ ...item, column });
  }
  flush();
  return blocks.sort((a, b) => a.top - b.top || a.column - b.column);
}

export function gridHours(days: readonly (readonly GridBlock[])[]) {
  const blocks = days.flat();
  return {
    first: Math.min(
      FIRST_HOUR,
      ...blocks.map((block) => Math.floor(block.top / 60)),
    ),
    last: Math.min(
      24,
      Math.max(LAST_HOUR, ...blocks.map((block) => Math.ceil(block.end / 60))),
    ),
  };
}

export function nextBlockId(
  days: readonly (readonly GridBlock[])[],
  current: string,
  key: string,
): string | undefined {
  const filled = days.filter((day) => day.length);
  if (key === 'Home') return filled[0]?.[0]?.id;
  if (key === 'End') return filled.at(-1)?.at(-1)?.id;
  const dayIndex = filled.findIndex((day) =>
    day.some((block) => block.id === current),
  );
  const day = filled[dayIndex];
  if (!day) return undefined;
  const index = day.findIndex((block) => block.id === current);
  if (key === 'ArrowUp') return day[index - 1]?.id;
  if (key === 'ArrowDown') return day[index + 1]?.id;
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return undefined;
  const other = filled[dayIndex + (key === 'ArrowLeft' ? -1 : 1)];
  return other?.[Math.min(index, other.length - 1)]?.id;
}
