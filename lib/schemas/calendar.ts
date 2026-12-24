import { z } from 'zod';
import {
  CALENDAR_DATE_MAX,
  CALENDAR_DATE_MIN,
  CALENDAR_MAX_DAYS,
  CALENDAR_ROW_CAP,
} from '../calendar-options';
import { INTERVIEW_KINDS, INTERVIEW_STATUSES } from '../interview-options';

const DAY_MS = 86_400_000;

const day = z.iso
  .date()
  .refine(
    (value) => value >= CALENDAR_DATE_MIN && value <= CALENDAR_DATE_MAX,
    'invalid_date',
  );

export const calendarQuerySchema = z
  .strictObject({
    from: day.meta({ description: 'First Europe/Kyiv day, inclusive.' }),
    to: day.meta({ description: 'Last Europe/Kyiv day, inclusive.' }),
  })
  .refine(
    ({ from, to }) => {
      const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
      return days >= 1 && days <= CALENDAR_MAX_DAYS;
    },
    { path: ['to'], message: 'invalid_range' },
  );
export type CalendarQuery = z.output<typeof calendarQuerySchema>;

export const calendarParticipantSchema = z
  .strictObject({
    userId: z.uuid(),
    name: z.string(),
    role: z.enum(['RECRUITER', 'TEAM_LEAD']).nullable(),
    organiser: z.boolean(),
  })
  .meta({ id: 'CalendarParticipant' });
export type CalendarParticipant = z.output<typeof calendarParticipantSchema>;

export const calendarEventSchema = z
  .strictObject({
    interviewId: z.uuid(),
    applicationId: z.uuid(),
    candidateId: z.uuid(),
    candidateName: z.string(),
    kind: z.enum(INTERVIEW_KINDS),
    status: z.enum(INTERVIEW_STATUSES).exclude(['CANCELLED']),
    reschedulePending: z.boolean(),
    startsAt: z.iso.datetime(),
    durationMinutes: z.number().int(),
    meetUrl: z.string().nullable(),
    vacancy: z.strictObject({
      id: z.uuid(),
      title: z.string(),
      workFormat: z.enum(['REMOTE', 'OFFICE', 'HYBRID']).nullable(),
    }),
    vertical: z.strictObject({ id: z.uuid(), name: z.string() }),
    participants: z.array(calendarParticipantSchema),
    recruiterSummary: z.string().nullable(),
  })
  .meta({ id: 'CalendarEvent' });
export type CalendarEventItem = z.output<typeof calendarEventSchema>;

export const calendarSchema = z
  .strictObject({
    items: z.array(calendarEventSchema).max(CALENDAR_ROW_CAP),
    truncated: z.boolean(),
  })
  .meta({ id: 'Calendar' });
export type Calendar = z.output<typeof calendarSchema>;

export const interviewParamsSchema = z.strictObject({ interviewId: z.uuid() });
