import { describe, expect, it } from 'vitest';
import { calendarSchema } from '@/lib/schemas/calendar';
import { polygraphCalendarStatus } from '@/server/domain/polygraph/state';
import { polygraphCalendar } from '@/server/integrations/calendar/ics';
import { calendarEvent, polygraphEvent } from './fixtures';

const session = {
  polygraphId: '12121212-1212-4121-8121-121212121212',
  revision: 0,
  startsAt: new Date('2027-01-14T09:00:00Z'),
  issuedAt: new Date('2027-01-10T08:00:00Z'),
  place: 'Київ, вул. Січових Стрільців; 1\\2\nповерх 3',
  candidateName: 'Марія Ткачук',
  vacancyTitle: 'Медіабаєр — Facebook',
};
const unfold = (file: string) => file.replaceAll('\r\n ', '').split('\r\n');

describe('polygraph calendar status [UI-04, D242, D258]', () => {
  it.each([
    ['SCHEDULED', 'SCHEDULED'],
    ['NO_SHOW', 'NO_SHOW_CANDIDATE'],
    ['PENDING_REVIEW', 'COMPLETED'],
    ['RESULT_RETURNED', 'COMPLETED'],
    ['PASSED', 'COMPLETED'],
    ['FAILED', 'COMPLETED'],
    ['NOT_CONFIRMED', 'COMPLETED'],
  ] as const)('%s reads as %s', (status, state) => {
    expect(polygraphCalendarStatus(status)).toBe(state);
  });

  it.each(['UNASSIGNED', 'ASSIGNED', 'CANCELLED'] as const)(
    'has no event for %s',
    (status) => {
      expect(() => polygraphCalendarStatus(status)).toThrow();
    },
  );
});

describe('polygraph .ics [UI-04, D253]', () => {
  it('names the session and puts the escaped city and address as the place', () => {
    expect(unfold(polygraphCalendar(session))).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Hiring//Interview//UK',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${session.polygraphId}`,
      'SEQUENCE:0',
      'DTSTAMP:20270110T080000Z',
      'DTSTART:20270114T090000Z',
      'DTEND:20270114T100000Z',
      'SUMMARY:Поліграф: Марія Ткачук\\, Медіабаєр — Facebook',
      'LOCATION:Київ\\, вул. Січових Стрільців\\; 1\\\\2\\nповерх 3',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it('folds long lines at 75 octets without splitting a letter', () => {
    const file = polygraphCalendar({ ...session, place: 'ї'.repeat(200) });
    const encoder = new TextEncoder();
    for (const line of file.split('\r\n'))
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    expect(unfold(file)).toContain(`LOCATION:${'ї'.repeat(200)}`);
  });

  it('leaves the place out when there is none', () => {
    expect(polygraphCalendar({ ...session, place: null })).not.toContain(
      'LOCATION',
    );
  });

  it('keeps a control character out of the file', () => {
    expect(
      polygraphCalendar({ ...session, place: 'Київ\u0000' }),
    ).not.toContain('\u0000');
  });
});

describe('calendar contract [UI-04]', () => {
  const parse = (item: object) =>
    calendarSchema.safeParse({ items: [item], truncated: false }).success;

  it('accepts both shapes', () => {
    expect(parse(calendarEvent())).toBe(true);
    expect(parse(polygraphEvent())).toBe(true);
  });

  it.each([
    { result: 'PASSED' },
    { comment: 'x' },
    { fileId: 'x' },
    { status: 'RESCHEDULE_PENDING' },
    { meetUrl: 'https://meet.google.com/abc-defg-hij' },
  ])('refuses %o on a session', (extra) => {
    expect(parse({ ...polygraphEvent(), ...extra })).toBe(false);
  });

  it('refuses a place on an interview', () => {
    expect(parse({ ...calendarEvent(), place: 'Київ' })).toBe(false);
  });
});
