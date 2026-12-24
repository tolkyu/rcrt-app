import { describe, expect, it } from 'vitest';
import { EVENT_PAYLOADS } from '@/server/events';

const id = '0b6f0f3e-4a59-4d43-9a52-3c2b7f1b9d10';
const at = '2027-01-12T13:00:00.000Z';

const payloads = {
  'interview.scheduled': {
    kind: 'TL_INTERVIEW',
    interviewId: id,
    scheduledAt: at,
  },
  'interview.updated': {
    kind: 'SCREENING',
    interviewId: id,
    previousAt: at,
    scheduledAt: at,
    linkChanged: true,
    durationMinutes: null,
  },
  'interview.result_recorded': {
    interviewId: id,
    result: 'PASS',
    onBehalf: true,
  },
  'interview.reschedule_requested': {
    interviewId: id,
    requestId: id,
    slots: [at],
  },
  'interview.reschedule_answered': {
    interviewId: id,
    requestId: id,
    outcome: 'COUNTERED',
  },
  'interview.reschedule_escalated': {
    interviewId: id,
    requestId: id,
    recipientUserIds: [id],
  },
  'interview.no_show': { interviewId: id, who: 'TL' },
  'candidate_email.sent': { interviewId: id, type: 'TL_INVITE' },
  'candidate_email.failed': { interviewId: id, type: 'TL_CHANGED' },
  'candidate_email.sent_manually': { interviewId: id, type: 'TL_INVITE' },
} as const;

describe('interview event payloads carry no free text or contacts [HIST-01, D200-14]', () => {
  it.each(Object.entries(payloads))('%s', (type, payload) => {
    const schema = EVENT_PAYLOADS[type as keyof typeof payloads];
    expect(schema.parse(payload)).toEqual(payload);
    for (const extra of ['feedback', 'comment', 'email', 'meetUrl', 'name'])
      expect(
        schema.safeParse({ ...payload, [extra]: 'private' }).success,
        extra,
      ).toBe(false);
  });

  it.each(['CONFIRMED', 'CLOSED_BY_RESULT', 'CLOSED_BY_NO_SHOW'])(
    'accepts the %s answer of a reschedule request [ADR-025 §9]',
    (outcome) => {
      const payload = { interviewId: id, requestId: id, outcome };
      expect(
        EVENT_PAYLOADS['interview.reschedule_answered'].parse(payload),
      ).toEqual(payload);
    },
  );

  it('keeps the screening payload and needs a time for a Team Lead interview', () => {
    const schema = EVENT_PAYLOADS['interview.scheduled'];
    expect(
      schema.safeParse({ kind: 'SCREENING', interviewId: id }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ kind: 'TL_INTERVIEW', interviewId: id }).success,
    ).toBe(false);
  });
});
