import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { STAGE_CHANGE_VIA } from '@/lib/application-actions';
import { appendEvent, EVENT_PAYLOADS, type EventDraft } from '@/server/events';

const probationId = randomUUID();
const ownerId = randomUUID();
const recipientUserIds = [randomUUID()];
const closed = {
  probationId,
  startDate: '2027-01-10',
  actualEndDate: '2027-02-20',
  plannedEndDate: '2027-04-09',
  ownerId,
};

const payloads = {
  'probation.started': {
    probationId,
    offerId: randomUUID(),
    offerVersionNo: 1,
    startDate: '2027-01-10',
    days: 90,
    plannedEndDate: '2027-04-09',
    ownerId,
    sourcerId: randomUUID(),
  },
  'probation.passed': { ...closed, early: true, override: false },
  'probation.failed': {
    ...closed,
    reasonCode: 'LEFT_VOLUNTARILY',
    daysWorked: 42,
  },
  'probation.corrected': {
    probationId,
    previousStartDate: '2027-01-10',
    startDate: '2027-01-08',
    previousPlannedEndDate: '2027-04-09',
    plannedEndDate: '2027-04-07',
  },
  'probation.reopened': {
    probationId,
    previousStatus: 'FAILED',
    previousActualEndDate: '2027-02-20',
  },
} as const;
type Type = keyof typeof payloads;
const types = Object.keys(payloads) as Type[];

describe('probation events [PROB-01..05, ADR-030 §4.3]', () => {
  it('lists every probation event', () => {
    expect(
      Object.keys(EVENT_PAYLOADS)
        .filter((type) => type.startsWith('probation.'))
        .sort(),
    ).toEqual([...types].sort());
  });

  it.each(types)('%s holds ids, dates and codes only', (type) => {
    const schema = EVENT_PAYLOADS[type];
    expect(schema.parse(payloads[type])).toEqual(payloads[type]);
    const addressed = { ...payloads[type], recipientUserIds };
    expect(schema.parse(addressed)).toEqual(addressed);
    for (const extra of [
      { fullName: 'x' },
      { candidateName: 'x' },
      { comment: 'x' },
      { salary: '100000' },
      { amountMinor: '100000' },
      { currency: 'USD' },
    ])
      expect(schema.safeParse({ ...payloads[type], ...extra }).success).toBe(
        false,
      );
  });

  it.each([
    ['probation.started', { days: 29 }],
    ['probation.started', { days: 91 }],
    ['probation.started', { startDate: '2027-01-10T00:00:00Z' }],
    ['probation.failed', { reasonCode: 'free text' }],
    ['probation.failed', { daysWorked: 0 }],
    ['probation.reopened', { previousStatus: 'ACTIVE' }],
  ] as const)('%s refuses %o', (type, patch) => {
    expect(
      EVENT_PAYLOADS[type].safeParse({ ...payloads[type], ...patch }).success,
    ).toBe(false);
  });

  it.each<Pick<EventDraft, 'pii' | 'sensitivity'>>([
    { pii: { fullName: 'x' } },
    { pii: { comment: 'x', salary: '100000' } },
    { pii: { comment: '' } },
    { sensitivity: 'SALARY' },
  ])('refuses %o before any write', async (extra) => {
    for (const type of types)
      await expect(
        appendEvent(undefined as never, undefined as never, {
          type,
          subjectType: 'probation',
          subjectId: probationId,
          payload: payloads[type],
          ...extra,
        }),
      ).rejects.toThrow('holds only a comment');
  });

  it.each(STAGE_CHANGE_VIA.slice(-5))(
    'accepts the stage change via %s',
    (via) => {
      expect(
        EVENT_PAYLOADS['application.stage_changed'].safeParse({
          from: 'OFFER',
          to: 'PROBATION',
          via,
        }).success,
      ).toBe(true);
    },
  );

  it('adds optional recipients to the vacancy status change', () => {
    const schema = EVENT_PAYLOADS['vacancy.status_changed'];
    const change = { from: 'OPEN', to: 'FILLED' };
    expect(schema.parse(change)).toEqual(change);
    expect(schema.parse({ ...change, recipientUserIds })).toEqual({
      ...change,
      recipientUserIds,
    });
    expect(schema.safeParse({ ...change, recipientUserIds: [] }).success).toBe(
      false,
    );
  });
});
