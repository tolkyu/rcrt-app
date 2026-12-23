import { describe, expect, it } from 'vitest';
import {
  CANDIDATE_EMAIL_TYPES,
  INTERVIEW_STATUSES,
} from '../../../lib/interview-options';
import {
  inviteType,
  sinceLastLetter,
  reminderTimes,
  retryAt,
  sendDecision,
  type SendFacts,
} from '../../../server/domain/notification/candidate-email';

const start = new Date('2027-01-12T13:00:00Z');
const hour = 3_600_000;
const at = (offsetMs: number) => new Date(start.getTime() + offsetMs);

const due = (startsAt: Date, now: Date) =>
  reminderTimes(startsAt, now).map(
    ({ type, dueAt }) => `${type} ${dueAt.toISOString()}`,
  );

describe('reminder times [PIPE-05, D200]', () => {
  it('plans 24 h and 1 h before the start', () => {
    expect(due(start, at(-48 * hour))).toEqual([
      'TL_REMINDER_24H 2027-01-11T13:00:00.000Z',
      'TL_REMINDER_1H 2027-01-12T12:00:00.000Z',
    ]);
  });

  it.each([
    [-24 * hour - 1, 2],
    [-24 * hour, 1],
    [-hour - 1, 1],
    [-hour, 0],
    [0, 0],
  ])('skips a reminder that is already due at start %d ms', (offset, count) => {
    expect(reminderTimes(start, at(offset))).toHaveLength(count);
  });

  it('counts exact hours across the Kyiv clock change of 28.03.2027', () => {
    expect(
      due(
        new Date('2027-03-29T10:00:00+03:00'),
        new Date('2027-03-01T00:00:00Z'),
      ),
    ).toEqual([
      'TL_REMINDER_24H 2027-03-28T07:00:00.000Z',
      'TL_REMINDER_1H 2027-03-29T06:00:00.000Z',
    ]);
  });
});

describe('letter type [PIPE-05, D200-5]', () => {
  const base = {
    kind: 'TL_INTERVIEW',
    invitedBefore: false,
    timeChanged: false,
    linkChanged: false,
    startsAt: start,
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    now: at(-1),
  } as const;

  it.each([
    ['TL_INTERVIEW', false, false, false, 'TL_INVITE'],
    ['TL_INTERVIEW', false, true, true, 'TL_INVITE'],
    ['TL_INTERVIEW', true, true, false, 'TL_CHANGED'],
    ['TL_INTERVIEW', true, true, true, 'TL_CHANGED'],
    ['TL_INTERVIEW', true, false, true, 'TL_LINK_CHANGED'],
    ['TL_INTERVIEW', true, false, false, null],
    ['SCREENING', false, false, false, 'SCREENING_INVITE'],
    ['SCREENING', true, true, true, 'SCREENING_CHANGED'],
    ['SCREENING', true, false, true, 'SCREENING_LINK_CHANGED'],
    ['SCREENING', true, false, false, null],
  ] as const)(
    '%s invited=%s time=%s link=%s',
    (kind, invitedBefore, timeChanged, linkChanged, expected) => {
      expect(
        inviteType({
          ...base,
          kind,
          invitedBefore,
          timeChanged,
          linkChanged,
        }),
      ).toBe(expected);
    },
  );

  it.each([
    ['unsent move, then link edit', -hour, 1, 3, 'TL_CHANGED'],
    ['unsent link edit, then duration only', 0, 1, 2, 'TL_LINK_CHANGED'],
    ['duration only since the letter', 0, 2, 2, null],
  ] as const)(
    'judges against the last received letter: %s [D202-9]',
    (_, sentOffset, sentRevision, revision, expected) => {
      const since = sinceLastLetter(
        { startsAt: at(sentOffset).toISOString(), revision: sentRevision },
        { startsAt: start, revision },
      );
      expect(inviteType({ ...base, ...since })).toBe(expected);
    },
  );

  it.each([null, { revision: 1 }])(
    'invites when no letter was received: %j',
    (last) => {
      expect(sinceLastLetter(last, { startsAt: start, revision: 4 })).toEqual({
        invitedBefore: false,
        timeChanged: false,
        linkChanged: false,
      });
    },
  );

  it('needs a link and a future time', () => {
    expect(inviteType({ ...base, meetUrl: null })).toBeNull();
    expect(inviteType({ ...base, now: start })).toBeNull();
    expect(inviteType({ ...base, now: at(1) })).toBeNull();
  });
});

describe('send-time guard [PIPE-05, PIPE-10, D200-8]', () => {
  const facts: SendFacts = {
    type: 'TL_INVITE',
    revision: 2,
    configured: true,
    interview: { status: 'SCHEDULED', revision: 2, startsAt: start },
    applicationActive: true,
    recruiterActive: true,
    vacancy: { status: 'OPEN', deleted: false },
    candidate: { gone: false, hasEmail: true, hasConsent: true },
  };
  const now = at(-2 * hour);
  const reason = (patch: Partial<SendFacts>, when = now) => {
    const decision = sendDecision({ ...facts, ...patch }, when);
    return decision.send ? 'SEND' : decision.reason;
  };

  it('sends every type when nothing is in the way', () => {
    for (const type of CANDIDATE_EMAIL_TYPES)
      expect(reason({ type })).toBe('SEND');
  });

  it('keeps reminders, not invitations, while a reschedule is pending', () => {
    for (const status of INTERVIEW_STATUSES)
      for (const type of CANDIDATE_EMAIL_TYPES) {
        const open =
          status === 'SCHEDULED' ||
          (status === 'RESCHEDULE_PENDING' && type.includes('REMINDER'));
        expect(
          reason({ type, interview: { ...facts.interview, status } }),
        ).toBe(open ? 'SEND' : 'STALE');
      }
  });

  it('drops an outdated revision', () => {
    expect(reason({ revision: 1 })).toBe('STALE');
  });

  it.each([
    ['TL_INVITE', -1, 'SEND'],
    ['TL_INVITE', 0, 'EXPIRED'],
    ['TL_REMINDER_1H', -1, 'SEND'],
    ['TL_REMINDER_1H', 0, 'EXPIRED'],
    ['TL_REMINDER_24H', -hour - 1, 'SEND'],
    ['TL_REMINDER_24H', -hour, 'EXPIRED'],
  ] as const)('%s at start %d ms', (type, offset, expected) => {
    expect(reason({ type }, at(offset))).toBe(expected);
  });

  it.each([
    ['OPEN', 'SEND'],
    ['FILLED', 'SEND'],
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
    ['DRAFT', 'VACANCY_NOT_OPEN'],
  ] as const)('on a %s vacancy: %s', (status, expected) => {
    expect(reason({ vacancy: { status, deleted: false } })).toBe(expected);
  });

  it('refuses deleted records and closed applications', () => {
    expect(reason({ applicationActive: false })).toBe('GONE');
    expect(reason({ vacancy: { status: 'OPEN', deleted: true } })).toBe('GONE');
    expect(reason({ candidate: { ...facts.candidate, gone: true } })).toBe(
      'GONE',
    );
  });

  it('reports configuration, email and consent in that order', () => {
    const none = { gone: false, hasEmail: false, hasConsent: false };
    expect(reason({ configured: false, candidate: none })).toBe(
      'NOT_CONFIGURED',
    );
    expect(reason({ candidate: none })).toBe('NO_EMAIL');
    expect(reason({ candidate: { ...none, hasEmail: true } })).toBe(
      'NO_CONSENT',
    );
  });
});

describe('retry backoff', () => {
  it('grows and stops after the eighth attempt', () => {
    const now = start;
    const delays = [1, 2, 3, 4, 5, 6, 7].map(
      (attempts) =>
        (retryAt(attempts, now)!.getTime() - now.getTime()) / 60_000,
    );
    expect(delays).toEqual([1, 5, 15, 60, 180, 360, 720]);
    expect(retryAt(8, now)).toBeNull();
    expect(retryAt(0, now)).toEqual(retryAt(1, now));
  });
});
