import { createTranslator } from 'use-intl/core';
import { LINE_BREAKING_CHARS } from '@/lib/visible-text';
import messages from '@/messages/uk.json';

const t = createTranslator({
  locale: 'uk',
  messages,
  namespace: 'email.calendar',
  timeZone: 'Europe/Kyiv',
});

const LINE_OCTETS = 75;
const MINUTE = 60_000;
const encoder = new TextEncoder();

export interface CalendarEvent {
  readonly interviewId: string;
  readonly revision: number;
  readonly startsAt: Date;
  readonly durationMinutes: number;
  readonly meetUrl: string;
  readonly issuedAt: Date;
}

const utc = (at: Date) =>
  at
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');

const controls = new RegExp(`[${LINE_BREAKING_CHARS}]`, 'gu');

const text = (value: string) =>
  value
    .replace(/\r\n?|[\n\u2028\u2029]/g, '\n')
    .replace(/[\\;,]/g, '\\$&')
    .replaceAll('\n', '\\n')
    .replace(controls, ' ');

function fold(line: string): string {
  let folded = '';
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > LINE_OCTETS) {
      folded += '\r\n ';
      octets = 1;
    }
    folded += char;
    octets += size;
  }
  return folded;
}

type StaffEvent = Omit<CalendarEvent, 'meetUrl'> & {
  readonly meetUrl: string | null;
};

function calendar(summary: string, event: StaffEvent): string {
  const meet = event.meetUrl?.replace(controls, '');
  const end = new Date(
    event.startsAt.getTime() + event.durationMinutes * MINUTE,
  );
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hiring//Interview//UK',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${text(event.interviewId)}`,
    `SEQUENCE:${event.revision}`,
    `DTSTAMP:${utc(event.issuedAt)}`,
    `DTSTART:${utc(event.startsAt)}`,
    `DTEND:${utc(end)}`,
    `SUMMARY:${text(summary)}`,
    ...(meet ? [`LOCATION:${text(meet)}`, `URL:${meet}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map((line) => `${fold(line)}\r\n`)
    .join('');
}

export function candidateCalendar(
  event: CalendarEvent & { readonly companyName: string },
): string {
  return calendar(t('candidateSummary', { company: event.companyName }), event);
}

export function staffCalendar(
  event: StaffEvent & {
    readonly candidateName: string;
    readonly vacancyTitle: string;
  },
): string {
  return calendar(
    t('staffSummary', {
      candidate: event.candidateName,
      vacancy: event.vacancyTitle,
    }),
    event,
  );
}
