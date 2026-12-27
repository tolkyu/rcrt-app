import type { CalendarEventItem } from '@/lib/schemas/calendar';

export const IDS = {
  interview: '11111111-1111-4111-8111-111111111111',
  second: '22222222-2222-4222-8222-222222222222',
  application: '33333333-3333-4333-8333-333333333333',
  candidate: '44444444-4444-4444-8444-444444444444',
  recruiter: '55555555-5555-4555-8555-555555555555',
  lead: '66666666-6666-4666-8666-666666666666',
  head: '77777777-7777-4777-8777-777777777777',
  gambling: '88888888-8888-4888-8888-888888888888',
  crypto: '99999999-9999-4999-8999-999999999999',
  vacancy: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
} as const;

type InterviewEvent = Extract<CalendarEventItem, { interviewId: string }>;
type PolygraphEvent = Extract<CalendarEventItem, { polygraphId: string }>;

export const calendarEvent = (
  overrides: Partial<InterviewEvent> = {},
): InterviewEvent => ({
  interviewId: IDS.interview,
  applicationId: IDS.application,
  candidateId: IDS.candidate,
  candidateName: 'Дмитро Литвин',
  kind: 'TL_INTERVIEW',
  status: 'SCHEDULED',
  reschedulePending: false,
  startsAt: '2026-11-18T09:00:00.000Z',
  durationMinutes: 60,
  meetUrl: 'https://meet.google.com/abc-defg-hij',
  vacancy: {
    id: IDS.vacancy,
    title: 'Медіабаєр — Facebook',
    workFormat: 'REMOTE',
  },
  vertical: { id: IDS.gambling, name: 'Гемблінг' },
  participants: [
    {
      userId: IDS.recruiter,
      name: 'Оксана Кравець',
      role: 'RECRUITER',
      organiser: true,
    },
    {
      userId: IDS.lead,
      name: 'Василь Петренко',
      role: 'TEAM_LEAD',
      organiser: false,
    },
  ],
  recruiterSummary: 'Чотири роки з Facebook',
  ...overrides,
});

export const polygraphEvent = (
  overrides: Partial<PolygraphEvent> = {},
): PolygraphEvent => ({
  polygraphId: IDS.head,
  applicationId: IDS.application,
  candidateId: IDS.candidate,
  candidateName: 'Марія Ткачук',
  kind: 'POLYGRAPH',
  status: 'SCHEDULED',
  reschedulePending: false,
  startsAt: '2026-11-18T11:00:00.000Z',
  durationMinutes: 60,
  meetUrl: null,
  recruiterSummary: null,
  place: 'Київ, вул. Хрещатик, 1',
  vacancy: {
    id: IDS.vacancy,
    title: 'Медіабаєр — Facebook',
    workFormat: 'REMOTE',
  },
  vertical: { id: IDS.gambling, name: 'Гемблінг' },
  participants: [
    { userId: IDS.head, name: 'Ганна Савчук', role: 'HR', organiser: false },
  ],
  ...overrides,
});
