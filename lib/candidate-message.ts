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

export type PolygraphMessageInput =
  | {
      readonly kind: 'INVITATION' | 'RESCHEDULED';
      readonly scheduledAt: string;
      readonly city: string;
      readonly address: string;
      readonly directions: string | null;
    }
  | { readonly kind: 'CANCELLED'; readonly scheduledAt: string };

export function polygraphMessage(
  t: (
    key:
      | 'text.polygraphInvite'
      | 'text.polygraphMoved'
      | 'text.polygraphCancelled',
    values: {
      at: Date;
      city: string;
      address: string;
      directions: string;
      hasDirections: 'yes' | 'no';
    },
  ) => string,
  input: PolygraphMessageInput,
  now: Date,
): string | null {
  const at = new Date(input.scheduledAt);
  if (!(at.getTime() > now.getTime())) return null;
  const place =
    input.kind === 'CANCELLED'
      ? { city: '', address: '', directions: null }
      : input;
  return t(
    input.kind === 'CANCELLED'
      ? 'text.polygraphCancelled'
      : input.kind === 'RESCHEDULED'
        ? 'text.polygraphMoved'
        : 'text.polygraphInvite',
    {
      at,
      city: place.city,
      address: place.address,
      directions: place.directions ?? '',
      hasDirections: place.directions ? 'yes' : 'no',
    },
  );
}
