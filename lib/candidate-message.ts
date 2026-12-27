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

type Kind = (typeof INTERVIEW_KINDS)[number];

export type CandidateMessageInput = {
  readonly change: CandidateMessageChange;
  readonly startsAt: string;
  readonly meetUrl: string | null;
} & (
  | {
      readonly kind: Extract<Kind, 'SCREENING'>;
      readonly durationMinutes?: number;
    }
  | {
      readonly kind: Exclude<Kind, 'SCREENING'>;
      readonly durationMinutes: number;
    }
);

type MessageKey = (typeof KEYS)[keyof typeof KEYS][CandidateMessageChange];

export function candidateMessage(
  t: (
    key: MessageKey,
    values: { at: Date; duration: number; url: string },
  ) => string,
  {
    kind,
    change,
    startsAt,
    durationMinutes = 0,
    meetUrl,
  }: CandidateMessageInput,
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

export interface PolygraphMessageInput {
  readonly kind: 'INVITATION' | 'RESCHEDULED';
  readonly scheduledAt: string;
  readonly city: string;
  readonly address: string;
  readonly directions: string | null;
}

export function polygraphMessage(
  t: (
    key: 'text.polygraphInvite' | 'text.polygraphMoved',
    values: {
      at: Date;
      city: string;
      address: string;
      directions: string;
      hasDirections: 'yes' | 'no';
    },
  ) => string,
  { kind, scheduledAt, city, address, directions }: PolygraphMessageInput,
  now: Date,
): string | null {
  const at = new Date(scheduledAt);
  if (!(at.getTime() > now.getTime())) return null;
  return t(
    kind === 'RESCHEDULED' ? 'text.polygraphMoved' : 'text.polygraphInvite',
    {
      at,
      city,
      address,
      directions: directions ?? '',
      hasDirections: directions ? 'yes' : 'no',
    },
  );
}
