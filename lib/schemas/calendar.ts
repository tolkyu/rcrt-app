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
    role: z.enum(['RECRUITER', 'TEAM_LEAD', 'HR', 'HEAD_HR']).nullable(),
    organiser: z.boolean(),
  })
  .meta({ id: 'CalendarParticipant' });
export type CalendarParticipant = z.output<typeof calendarParticipantSchema>;

const eventShape = {
  applicationId: z.uuid(),
  candidateId: z.uuid(),
  candidateName: z.string(),
  startsAt: z.iso.datetime(),
  durationMinutes: z.number().int(),
  vacancy: z.strictObject({
    id: z.uuid(),
    title: z.string(),
    workFormat: z.enum(['REMOTE', 'OFFICE', 'HYBRID']).nullable(),
  }),
  vertical: z.strictObject({ id: z.uuid(), name: z.string() }),
  participants: z.array(calendarParticipantSchema),
};

const interviewEventSchema = z.strictObject({
  ...eventShape,
  interviewId: z.uuid(),
  kind: z.enum(INTERVIEW_KINDS),
  status: z.enum(INTERVIEW_STATUSES).exclude(['CANCELLED']),
  reschedulePending: z.boolean(),
  meetUrl: z.string().nullable(),
  recruiterSummary: z.string().nullable(),
});

const polygraphEventSchema = z.strictObject({
  ...eventShape,
  polygraphId: z.uuid(),
  kind: z.literal('POLYGRAPH'),
  status: z.enum(['SCHEDULED', 'NO_SHOW_CANDIDATE', 'COMPLETED']),
  reschedulePending: z.literal(false),
  meetUrl: z.null(),
  recruiterSummary: z.null(),
  place: z.string().nullable(),
});

export const calendarEventSchema = z
  .discriminatedUnion('kind', [interviewEventSchema, polygraphEventSchema])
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
export const polygraphParamsSchema = z.strictObject({ polygraphId: z.uuid() });
