import type { INTERVIEW_KINDS } from './interview-options';

const KEYS = {
  TL_INTERVIEW: {
    invite: 'text.interviewInvite',
    moved: 'text.interviewMoved',
    link: 'text.interviewLink',
  },
  SCREENING: {
    invite: 'text.screeningInvite',
    moved: 'text.screeningMoved',
    link: 'text.screeningLink',
  },
} as const;

export type CandidateMessageChange = keyof (typeof KEYS)['SCREENING'];

export interface CandidateMessageInput {
  readonly kind: (typeof INTERVIEW_KINDS)[number];
  readonly change: CandidateMessageChange;
  readonly startsAt: string;
  readonly durationMinutes: number;
  readonly meetUrl: string | null;
}

type MessageKey = (typeof KEYS)[keyof typeof KEYS][CandidateMessageChange];

export function candidateMessage(
  t: (
    key: MessageKey,
    values: { at: Date; duration: number; url: string },
  ) => string,
  { kind, change, startsAt, durationMinutes, meetUrl }: CandidateMessageInput,
  now: Date,
): string | null {
  const at = new Date(startsAt);
  if (!meetUrl || !(at.getTime() > now.getTime())) return null;
  return t(KEYS[kind][change], {
    at,
    duration: durationMinutes,
    url: meetUrl,
  });
}
