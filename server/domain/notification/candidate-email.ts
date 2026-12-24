import {
  DELIVERY_ATTEMPTS_MAX,
  type CandidateEmailType,
  type DeliveryParams,
  type INTERVIEW_KINDS,
  type INTERVIEW_STATUSES,
} from '../../../lib/interview-options';
import type { VacancyStatus } from '../../authz/types';
import { vacancyPolicy } from '../pipeline/vacancy-policy';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const REMINDERS = [
  { type: 'TL_REMINDER_24H', leadMs: 24 * HOUR },
  { type: 'TL_REMINDER_1H', leadMs: HOUR },
] as const;

const RETRY_DELAYS_MINUTES = [1, 5, 15, 60, 180, 360, 720] as const;

export function reminderTimes(startsAt: Date, now: Date) {
  return REMINDERS.map(({ type, leadMs }) => ({
    type,
    dueAt: new Date(startsAt.getTime() - leadMs),
  })).filter(({ dueAt }) => dueAt.getTime() > now.getTime());
}

export function firstDueAt(
  type: CandidateEmailType,
  createdAt: Date,
  startsAt: Date,
): Date {
  const reminder = REMINDERS.find((item) => item.type === type);
  return reminder ? new Date(startsAt.getTime() - reminder.leadMs) : createdAt;
}

export type ImmediateEmailType = Exclude<
  CandidateEmailType,
  'TL_REMINDER_24H' | 'TL_REMINDER_1H'
>;

export function inviteType(input: {
  readonly kind: (typeof INTERVIEW_KINDS)[number];
  readonly invitedBefore: boolean;
  readonly timeChanged: boolean;
  readonly linkChanged: boolean;
  readonly startsAt: Date;
  readonly meetUrl: string | null;
  readonly now: Date;
}): ImmediateEmailType | null {
  if (!input.meetUrl || input.startsAt.getTime() <= input.now.getTime())
    return null;
  const screening = input.kind === 'SCREENING';
  if (!input.invitedBefore) return screening ? 'SCREENING_INVITE' : 'TL_INVITE';
  if (input.timeChanged) return screening ? 'SCREENING_CHANGED' : 'TL_CHANGED';
  if (!input.linkChanged) return null;
  return screening ? 'SCREENING_LINK_CHANGED' : 'TL_LINK_CHANGED';
}

export function sinceLastLetter(
  last: (DeliveryParams & { readonly revision: number }) | null,
  current: { readonly startsAt: Date; readonly revision: number },
) {
  const sentFor = last?.startsAt;
  if (!last || sentFor === undefined)
    return { invitedBefore: false, timeChanged: false, linkChanged: false };
  const timeChanged = Date.parse(sentFor) !== current.startsAt.getTime();
  return {
    invitedBefore: true,
    timeChanged,
    linkChanged: !timeChanged && last.revision !== current.revision,
  };
}

export type NotSendable =
  | 'NOT_CONFIGURED'
  | 'NO_EMAIL'
  | 'NO_CONSENT'
  | 'RECRUITER_INACTIVE'
  | 'VACANCY_ON_HOLD'
  | 'VACANCY_NOT_OPEN'
  | 'STALE'
  | 'EXPIRED'
  | 'GONE';

export interface SendFacts {
  readonly type: CandidateEmailType;
  readonly revision: number;
  readonly configured: boolean;
  readonly interview: {
    readonly status: (typeof INTERVIEW_STATUSES)[number];
    readonly revision: number;
    readonly startsAt: Date;
  };
  readonly applicationActive: boolean;
  readonly recruiterActive: boolean;
  readonly vacancy: {
    readonly status: VacancyStatus;
    readonly deleted: boolean;
  };
  readonly candidate: {
    readonly gone: boolean;
    readonly hasEmail: boolean;
    readonly hasConsent: boolean;
  };
}

function refusalOf(facts: SendFacts, now: Date): NotSendable | null {
  const { type, interview, vacancy, candidate } = facts;
  if (candidate.gone || vacancy.deleted || !facts.applicationActive)
    return 'GONE';
  const reminder = type === 'TL_REMINDER_24H' || type === 'TL_REMINDER_1H';
  const current =
    interview.status === 'SCHEDULED' ||
    (reminder && interview.status === 'RESCHEDULE_PENDING');
  if (!current || interview.revision !== facts.revision) return 'STALE';
  const remaining = interview.startsAt.getTime() - now.getTime();
  if (remaining <= (type === 'TL_REMINDER_24H' ? HOUR : 0)) return 'EXPIRED';
  if (!vacancyPolicy(vacancy.status).sendLetters)
    return vacancy.status === 'ON_HOLD'
      ? 'VACANCY_ON_HOLD'
      : 'VACANCY_NOT_OPEN';
  if (!facts.configured) return 'NOT_CONFIGURED';
  if (!candidate.hasEmail) return 'NO_EMAIL';
  if (!candidate.hasConsent) return 'NO_CONSENT';
  return facts.recruiterActive ? null : 'RECRUITER_INACTIVE';
}

export function sendDecision(
  facts: SendFacts,
  now: Date,
):
  | { readonly send: true }
  | { readonly send: false; readonly reason: NotSendable } {
  const reason = refusalOf(facts, now);
  return reason ? { send: false, reason } : { send: true };
}

export function retryAt(attempts: number, now: Date): Date | null {
  if (attempts >= DELIVERY_ATTEMPTS_MAX) return null;
  const minutes = RETRY_DELAYS_MINUTES[Math.max(attempts, 1) - 1]!;
  return new Date(now.getTime() + minutes * MINUTE);
}
