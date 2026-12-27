import { describe, expect, it } from 'vitest';
import {
  dayTitle,
  rangeTitle,
  shortWeekday,
  timeRange,
} from '@/components/calendar/calendar-format';
import {
  calendarUrlSearch,
  canJoin,
  endsAt,
  eventsByDay,
  eventState,
  filterEvents,
  parseCalendarUrl,
  participantOptions,
  stripDays,
  verticalOptions,
  weekOf,
  eventIdOf,
} from '@/components/calendar/calendar-model';
import { calendarEvent, IDS, polygraphEvent } from './fixtures';

const parse = (search: string) => {
  const params = new URLSearchParams(search);
  return parseCalendarUrl((name) => params.get(name));
};

describe('week boundaries [PIPE-04, ADR-025 §6]', () => {
  it.each([
    ['2026-11-16', '2026-11-16', '2026-11-22'],
    ['2026-11-22', '2026-11-16', '2026-11-22'],
    ['2026-12-31', '2026-12-28', '2027-01-03'],
    ['2026-10-25', '2026-10-19', '2026-10-25'],
    ['2027-03-28', '2027-03-22', '2027-03-28'],
  ])('%s belongs to the week %s..%s', (day, from, to) => {
    expect(weekOf(day)).toMatchObject({ from, to });
    expect(weekOf(day).days).toHaveLength(7);
  });

  it('keeps the query inside the range the API accepts', () => {
    expect(weekOf('2000-01-01').from).toBe('2000-01-01');
    expect(weekOf('2100-12-31').to).toBe('2100-12-31');
  });
});

describe('Kyiv days and times across DST', () => {
  it.each([
    ['2026-10-24T20:59:00.000Z', '2026-10-24'],
    ['2026-10-24T21:00:00.000Z', '2026-10-25'],
    ['2026-10-25T21:59:00.000Z', '2026-10-25'],
    ['2026-10-25T22:00:00.000Z', '2026-10-26'],
    ['2027-03-27T22:00:00.000Z', '2027-03-28'],
    ['2027-03-28T21:00:00.000Z', '2027-03-29'],
  ])('%s is grouped under %s', (startsAt, day) => {
    expect([...eventsByDay([calendarEvent({ startsAt })]).keys()]).toEqual([
      day,
    ]);
  });

  it.each([
    ['2026-10-25T00:30:00.000Z', 60, '03:30–03:30'],
    ['2027-03-28T00:30:00.000Z', 60, '02:30–04:30'],
    ['2026-11-18T09:00:00.000Z', 45, '11:00–11:45'],
  ])('shows the wall clock of %s', (startsAt, durationMinutes, text) => {
    const event = calendarEvent({ startsAt, durationMinutes });
    expect(timeRange(event.startsAt, endsAt(event))).toBe(text);
  });

  it('keeps the server order inside a day', () => {
    const items = [calendarEvent(), calendarEvent({ interviewId: IDS.second })];
    expect(eventsByDay(items).get('2026-11-18')).toEqual(items);
  });
});

describe('Ukrainian titles', () => {
  it('names a day and its short weekday', () => {
    expect(dayTitle('2026-11-18')).toBe('Середа, 18 листопада 2026');
    expect(shortWeekday('2026-11-16')).toBe('Пн');
  });

  it.each([
    ['2026-11-16', '2026-11-22', '16 – 22 листопада', '2026'],
    ['2026-11-30', '2026-12-06', '30 листопада – 6 грудня', '2026'],
    ['2026-12-28', '2027-01-03', '28 грудня 2026 – 3 січня', '2027'],
  ])('names the week %s..%s', (from, to, text, year) => {
    expect(rangeTitle(from, to)).toEqual({ text, year });
  });
});

describe('URL state', () => {
  it('round-trips the date, filters and the open event', () => {
    const search = `date=2026-11-18&type=SCREENING&vertical=${IDS.gambling}&participant=${IDS.lead}&event=${IDS.interview}`;
    expect(calendarUrlSearch(parse(search))).toBe(search);
  });

  it.each([
    'date=2026-02-30',
    'date=1999-12-31',
    'date=18.11.2026',
    'type=OFFER',
    'vertical=abc',
    'participant=1',
    'event=%27',
    'q=Литвин',
  ])('drops the invalid value in %s', (search) => {
    expect(calendarUrlSearch(parse(search))).toBe('');
  });
});

describe('filters and options', () => {
  const screening = calendarEvent({
    interviewId: IDS.second,
    kind: 'SCREENING',
    vertical: { id: IDS.crypto, name: 'Крипто' },
    participants: [
      {
        userId: IDS.head,
        name: 'Ганна Бойко',
        role: null,
        organiser: true,
      },
    ],
  });
  const items = [calendarEvent(), screening];

  it.each([
    [{ type: 'SCREENING' as const }, [IDS.second]],
    [{ vertical: IDS.gambling }, [IDS.interview]],
    [{ participant: IDS.lead }, [IDS.interview]],
    [{ participant: IDS.head }, [IDS.second]],
    [{ type: 'SCREENING' as const, vertical: IDS.gambling }, []],
    [{}, [IDS.interview, IDS.second]],
  ])('%o', (filters, ids) => {
    expect(filterEvents(items, filters).map(eventIdOf)).toEqual(ids);
  });

  it('offers recruiters and Team Leads of the period only, by name', () => {
    expect(participantOptions(items).map((person) => person.name)).toEqual([
      'Василь Петренко',
      'Оксана Кравець',
    ]);
  });

  it('merges visible verticals with the ones of the events', () => {
    expect(
      verticalOptions([{ id: IDS.gambling, name: 'Гемблінг' }], items).map(
        (item) => item.name,
      ),
    ).toEqual(['Гемблінг', 'Крипто']);
  });
});

describe('event state and actions', () => {
  it.each([
    ['SCHEDULED', false, null],
    ['RESCHEDULE_PENDING', true, 'pending'],
    ['COMPLETED', false, 'completed'],
    ['NO_SHOW_CANDIDATE', false, 'noShowCandidate'],
    ['NO_SHOW_TL', false, 'noShowLead'],
  ] as const)('%s', (status, reschedulePending, state) => {
    expect(eventState({ status, reschedulePending })).toBe(state);
  });

  it('offers to join until the end and only with a link', () => {
    const event = calendarEvent();
    expect(canJoin(event, endsAt(event) - 1)).toBe(true);
    expect(canJoin(event, endsAt(event))).toBe(false);
    expect(canJoin({ ...event, meetUrl: null }, 0)).toBe(false);
  });

  it('adds the weekend to the phone strip only when it matters', () => {
    const { days } = weekOf('2026-11-18');
    const length = (busy: string[], selected: string, today: string) =>
      stripDays(days, new Map(busy.map((day) => [day, []])), selected, today)
        .length;
    expect(length([], '2026-11-18', '2026-11-17')).toBe(5);
    expect(length(['2026-11-21'], '2026-11-18', '2026-11-17')).toBe(7);
    expect(length([], '2026-11-22', '2026-11-17')).toBe(7);
    expect(length([], '2026-11-18', '2026-11-21')).toBe(7);
  });
});

describe('polygraph events [UI-04, D249]', () => {
  const items = [calendarEvent(), polygraphEvent()];

  it('keeps the type filter and the attempt id in the URL', () => {
    const search = `type=POLYGRAPH&event=${IDS.head}`;
    expect(calendarUrlSearch(parse(search))).toBe(search);
  });

  it.each([
    [{ type: 'POLYGRAPH' as const }, [IDS.head]],
    [{ type: 'TL_INTERVIEW' as const }, [IDS.interview]],
    [{ participant: IDS.head }, [IDS.head]],
  ])('%o', (filters, ids) => {
    expect(filterEvents(items, filters).map(eventIdOf)).toEqual(ids);
  });

  it('offers the HR of a session as a participant', () => {
    expect(participantOptions([polygraphEvent()])).toEqual([
      { id: IDS.head, name: 'Ганна Савчук' },
    ]);
  });

  it('never offers to join', () => {
    expect(canJoin(polygraphEvent(), 0)).toBe(false);
  });

  it.each([
    ['2027-03-28T20:30:00.000Z', '2027-03-28'],
    ['2027-03-28T21:30:00.000Z', '2027-03-29'],
  ])('groups a session at %s under %s', (startsAt, day) => {
    expect([...eventsByDay([polygraphEvent({ startsAt })]).keys()]).toEqual([
      day,
    ]);
  });
});
