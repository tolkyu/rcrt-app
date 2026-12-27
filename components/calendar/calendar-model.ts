import {
  CALENDAR_DATE_MAX,
  CALENDAR_DATE_MIN,
  CALENDAR_KINDS,
} from '@/lib/calendar-options';
import { kyivDate } from '@/lib/kyiv-date';
import type { CalendarEventItem } from '@/lib/schemas/calendar';

export type EventKind = CalendarEventItem['kind'];

export interface CalendarFilters {
  readonly type?: EventKind | undefined;
  readonly vertical?: string | undefined;
  readonly participant?: string | undefined;
}

export const CALENDAR_VIEWS = ['week', 'day', 'list'] as const;
export type CalendarViewName = (typeof CALENDAR_VIEWS)[number];

export interface CalendarUrl extends CalendarFilters {
  readonly view?: CalendarViewName | undefined;
  readonly weekends?: '1' | undefined;
  readonly date?: string | undefined;
  readonly event?: string | undefined;
}

export interface Option {
  readonly id: string;
  readonly name: string;
}

export type EventState =
  'completed' | 'noShowCandidate' | 'noShowLead' | 'pending';

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);

export const clampDay = (day: string) => {
  if (day < CALENDAR_DATE_MIN) return CALENDAR_DATE_MIN;
  return day > CALENDAR_DATE_MAX ? CALENDAR_DATE_MAX : day;
};

const validDay = (value: string | null) =>
  value &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  addDays(value, 0) === value &&
  clampDay(value) === value
    ? value
    : undefined;

const validId = (value: string | null) =>
  value && UUID.test(value) ? value.toLowerCase() : undefined;

export function parseCalendarUrl(get: (name: string) => string | null) {
  const type = get('type');
  const view = get('view');
  return {
    view: CALENDAR_VIEWS.find((name) => name === view),
    weekends: get('weekends') === '1' ? '1' : undefined,
    date: validDay(get('date')),
    type: CALENDAR_KINDS.find((kind) => kind === type),
    vertical: validId(get('vertical')),
    participant: validId(get('participant')),
    event: validId(get('event')),
  } satisfies CalendarUrl;
}

export function calendarUrlSearch(url: CalendarUrl): string {
  const search = new URLSearchParams();
  for (const name of [
    'view',
    'weekends',
    'date',
    'type',
    'vertical',
    'participant',
    'event',
  ] as const) {
    const value = url[name];
    if (value) search.set(name, value);
  }
  return search.toString();
}

export function navigateCalendar(
  patch: CalendarUrl,
  history: 'replaceState' | 'pushState' = 'replaceState',
): void {
  const current = new URLSearchParams(window.location.search);
  const next = calendarUrlSearch({
    ...parseCalendarUrl((name) => current.get(name)),
    ...patch,
  });
  window.history[history](
    null,
    '',
    next ? `?${next}` : window.location.pathname,
  );
}

export const hasFilters = (filters: CalendarFilters) =>
  Boolean(filters.type || filters.vertical || filters.participant);

export function weekOf(day: string) {
  const weekday = (new Date(day).getUTCDay() + 6) % 7;
  const monday = addDays(day, -weekday);
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  return {
    days,
    from: clampDay(monday),
    to: clampDay(addDays(monday, 6)),
  };
}

export const isWeekend = (day: string) =>
  [0, 6].includes(new Date(day).getUTCDay());

export function stripDays(
  days: readonly string[],
  byDay: ReadonlyMap<string, unknown>,
  selected: string,
  today: string,
) {
  const weekend = days.some(
    (day) =>
      isWeekend(day) && (byDay.has(day) || day === selected || day === today),
  );
  return weekend ? days : days.filter((day) => !isWeekend(day));
}

export const hasWeekendEvents = (
  days: readonly string[],
  byDay: ReadonlyMap<string, unknown>,
) => days.some((day) => isWeekend(day) && byDay.has(day));

export function eventsByDay(items: readonly CalendarEventItem[]) {
  const byDay = new Map<string, CalendarEventItem[]>();
  for (const item of items) {
    const day = kyivDate(new Date(item.startsAt));
    const events = byDay.get(day);
    if (events) events.push(item);
    else byDay.set(day, [item]);
  }
  return byDay;
}

export const filterEvents = (
  items: readonly CalendarEventItem[],
  { type, vertical, participant }: CalendarFilters,
) =>
  items.filter(
    (item) =>
      (!type || item.kind === type) &&
      (!vertical || item.vertical.id === vertical) &&
      (!participant ||
        item.participants.some((person) => person.userId === participant)),
  );

const sorted = (options: Map<string, string>): Option[] =>
  [...options]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'uk'));

export function participantOptions(items: readonly CalendarEventItem[]) {
  const people = new Map<string, string>();
  for (const item of items)
    for (const person of item.participants)
      if (person.role) people.set(person.userId, person.name);
  return sorted(people);
}

export function verticalOptions(
  visible: readonly Option[],
  items: readonly CalendarEventItem[],
) {
  const verticals = new Map<string, string>();
  for (const { id, name } of visible) verticals.set(id, name);
  for (const item of items) verticals.set(item.vertical.id, item.vertical.name);
  return sorted(verticals);
}

export function eventState(
  event: Pick<CalendarEventItem, 'status' | 'reschedulePending'>,
): EventState | null {
  switch (event.status) {
    case 'COMPLETED':
      return 'completed';
    case 'NO_SHOW_CANDIDATE':
      return 'noShowCandidate';
    case 'NO_SHOW_TL':
      return 'noShowLead';
    case 'SCHEDULED':
    case 'RESCHEDULE_PENDING':
      return event.reschedulePending ? 'pending' : null;
    default: {
      const unknown: never = event.status;
      return unknown;
    }
  }
}

export const isMuted = (state: EventState | null) =>
  state !== null && state !== 'pending';

export const eventIdOf = (event: CalendarEventItem) =>
  event.kind === 'POLYGRAPH' ? event.polygraphId : event.interviewId;

export const candidateHref = (
  event: Pick<CalendarEventItem, 'candidateId' | 'applicationId'>,
) => `/candidates/${event.candidateId}?app=${event.applicationId}`;

export const endsAt = (
  event: Pick<CalendarEventItem, 'startsAt' | 'durationMinutes'>,
) => Date.parse(event.startsAt) + event.durationMinutes * 60_000;

export const canJoin = (
  event: Pick<CalendarEventItem, 'startsAt' | 'durationMinutes' | 'meetUrl'>,
  now: number,
) => Boolean(event.meetUrl) && now < endsAt(event);
