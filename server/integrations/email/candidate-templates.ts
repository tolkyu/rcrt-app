import { createTranslator } from 'use-intl/core';
import type { CandidateEmailType } from '@/lib/interview-options';
import { LINE_BREAKING_CHARS } from '@/lib/visible-text';
import messages from '@/messages/uk.json';
import { candidateCalendar, type CalendarEvent } from '../calendar/ics';
import { escapeHtml } from './templates';
import type { EmailMessage } from './transport';

const t = createTranslator({
  locale: 'uk',
  messages,
  namespace: 'email.candidate',
  timeZone: 'Europe/Kyiv',
});

const interviewInvite = {
  subject: 'subject.interviewInvite',
  body: 'body.interviewInvite',
  calendar: true,
} as const;
const reminder = {
  subject: 'subject.reminder',
  body: 'body.reminder',
  calendar: false,
} as const;

const LETTERS = {
  SCREENING_INVITE: {
    subject: 'subject.screeningInvite',
    body: 'body.screeningInvite',
    calendar: false,
  },
  SCREENING_CHANGED: {
    subject: 'subject.screeningChanged',
    body: 'body.changed',
    calendar: false,
  },
  SCREENING_LINK_CHANGED: {
    subject: 'subject.screeningLinkChanged',
    body: 'body.screeningLinkChanged',
    calendar: false,
  },
  TL_INVITE: interviewInvite,
  TL_CHANGED: {
    subject: 'subject.interviewChanged',
    body: 'body.changed',
    calendar: true,
  },
  TL_LINK_CHANGED: {
    subject: 'subject.interviewLinkChanged',
    body: 'body.interviewLinkChanged',
    calendar: true,
  },
  TL_REMINDER_24H: reminder,
  TL_REMINDER_1H: reminder,
} as const satisfies Record<CandidateEmailType, object>;

export interface LetterFacts {
  readonly candidateName: string;
  readonly startsAt: Date;
  readonly durationMinutes: number;
  readonly meetUrl: string;
}

const lineBreaks = new RegExp(`[${LINE_BREAKING_CHARS}]+`, 'gu');
const oneLine = (value: string) => value.replace(lineBreaks, ' ').trim();

export function candidateLetterText(
  type: CandidateEmailType,
  facts: LetterFacts,
): string {
  return t(LETTERS[type].body, {
    name: oneLine(facts.candidateName),
    at: facts.startsAt,
    duration: facts.durationMinutes,
    meet: facts.meetUrl,
  });
}

export function candidateLetterSubject(
  type: CandidateEmailType,
  company: string,
): string {
  return t(LETTERS[type].subject, { company });
}

export function cancellationText(
  facts: Pick<LetterFacts, 'candidateName' | 'startsAt'>,
): string {
  return t('body.cancelled', {
    name: oneLine(facts.candidateName),
    at: facts.startsAt,
  });
}

function html(body: string, meetUrl: string): string {
  const url = escapeHtml(meetUrl);
  const escaped = escapeHtml(body);
  const linked = url
    ? escaped.replaceAll(url, `<a href="${url}">${url}</a>`)
    : escaped;
  return `<!doctype html><html lang="uk"><body style="font-family:Inter,Arial,sans-serif;color:#0F172A;line-height:1.5"><p>${linked}</p></body></html>`;
}

export function candidateLetter(
  input: LetterFacts &
    Omit<CalendarEvent, keyof LetterFacts> & {
      readonly type: CandidateEmailType;
      readonly to: string;
      readonly replyTo: string;
      readonly sender: {
        readonly companyName: string;
        readonly from: string;
      };
    },
): EmailMessage {
  const letter = LETTERS[input.type];
  const company = input.sender.companyName;
  const body = candidateLetterText(input.type, input);
  return {
    to: input.to,
    replyTo: input.replyTo,
    from: { email: input.sender.from, name: t('senderName', { company }) },
    subject: candidateLetterSubject(input.type, company),
    html: html(body, input.meetUrl),
    text: body,
    attachments: letter.calendar
      ? [
          {
            filename: 'interview.ics',
            contentType: 'text/calendar; charset=utf-8',
            content: Buffer.from(
              candidateCalendar({ ...input, companyName: company }),
            ).toString('base64'),
          },
        ]
      : undefined,
  };
}
