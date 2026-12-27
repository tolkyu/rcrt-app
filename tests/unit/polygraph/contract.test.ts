import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { STAGE_CHANGE_VIA as CLIENT_VIA } from '@/lib/application-actions';
import { HISTORY_EVENT_TYPES } from '@/lib/candidate-history';
import {
  APPLICATION_SUBJECT_EVENT_TYPES,
  VACANCY_SUBJECT_EVENT_TYPES,
} from '@/lib/vacancy-history-types';
import {
  appendEvent,
  EVENT_PAYLOADS,
  STAGE_CHANGE_VIA,
  type EventDraft,
} from '@/server/events';
import { keyedRequestHash, requestHash } from '@/server/security/idempotency';

const ref = { polygraphId: randomUUID(), attemptNo: 1 };
const instant = '2027-01-14T09:00:00.000Z';
const recipientUserIds = [randomUUID()];

const payloads = {
  'polygraph.assigned': { ...ref, hrUserId: randomUUID(), recipientUserIds },
  'polygraph.scheduled': { ...ref, scheduledAt: instant, recipientUserIds },
  'polygraph.rescheduled': {
    ...ref,
    scheduledAt: instant,
    previousAt: instant,
    recipientUserIds,
  },
  'polygraph.no_show': { ...ref, recipientUserIds },
  'polygraph.result_recorded': { ...ref, recipientUserIds },
  'polygraph.result_returned': { ...ref, recipientUserIds },
  'polygraph.reviewed': { ...ref, recipientUserIds },
  'polygraph.retake_requested': { ...ref, recipientUserIds },
  'polygraph.cancelled': ref,
} as const;
type Type = keyof typeof payloads;
const types = Object.keys(payloads) as Type[];

describe('polygraph events [HIST-01, D242]', () => {
  it('lists every polygraph event', () => {
    expect(
      Object.keys(EVENT_PAYLOADS)
        .filter((type) => type.startsWith('polygraph.'))
        .sort(),
    ).toEqual([...types].sort());
  });

  it.each(types)('%s accepts its payload and nothing sensitive', (type) => {
    const schema = EVENT_PAYLOADS[type];
    expect(schema.parse(payloads[type])).toEqual(payloads[type]);
    for (const extra of [
      { outcome: 'PASS' },
      { decision: 'CONFIRM' },
      { result: 'FAILED' },
      { status: 'PASSED' },
      { comment: 'x' },
      { address: 'x' },
      { fileId: randomUUID() },
    ])
      expect(schema.safeParse({ ...payloads[type], ...extra }).success).toBe(
        false,
      );
    expect(schema.safeParse({ ...payloads[type], attemptNo: 0 }).success).toBe(
      false,
    );
  });

  it('gives a cancellation no addressees', () => {
    expect(
      EVENT_PAYLOADS['polygraph.cancelled'].safeParse({
        ...ref,
        recipientUserIds,
      }).success,
    ).toBe(false);
  });

  it.each([{ pii: { comment: 'x' } }, { sensitivity: 'POLYGRAPH' as const }])(
    'refuses %o before any write',
    async (extra) => {
      const append = appendEvent(undefined as never, undefined as never, {
        type: 'polygraph.cancelled',
        subjectType: 'polygraph',
        subjectId: ref.polygraphId,
        payload: ref,
        ...extra,
      });
      await expect(append).rejects.toThrow('is GENERAL');
    },
  );

  it.each<Pick<EventDraft, 'pii' | 'sensitivity'>>([
    { pii: { comment: '' } },
    { pii: { comment: 'x', outcome: 'PASS' } },
    { pii: { comment: 'x' }, sensitivity: 'POLYGRAPH' as const },
  ])('keeps only the retake comment aside, not %o', async (extra) => {
    const append = appendEvent(undefined as never, undefined as never, {
      type: 'polygraph.retake_requested',
      subjectType: 'polygraph',
      subjectId: ref.polygraphId,
      payload: ref,
      ...extra,
    });
    await expect(append).rejects.toThrow('is GENERAL');
  });

  it('registers candidate timeline events and keeps them out of vacancy history [D258]', () => {
    expect(
      HISTORY_EVENT_TYPES.filter((type) =>
        type.startsWith('polygraph.'),
      ).sort(),
    ).toEqual([...types].sort());
    for (const list of [
      VACANCY_SUBJECT_EVENT_TYPES,
      APPLICATION_SUBJECT_EVENT_TYPES,
    ])
      expect(list.filter((type) => type.startsWith('polygraph.'))).toEqual([]);
  });

  it('keeps the client and server stage change sources equal', () => {
    expect(CLIENT_VIA).toEqual(STAGE_CHANGE_VIA);
  });
});

describe('keyed request hash [ADR-028 §7]', () => {
  const secret = 'a'.repeat(32);
  const body = { applicationId: 'id', outcome: 'PASS', comment: 'x' };

  it('ignores key order and omitted optionals', () => {
    expect(keyedRequestHash(body, secret)).toBe(
      keyedRequestHash(
        {
          comment: 'x',
          outcome: 'PASS',
          applicationId: 'id',
          fileId: undefined,
        },
        secret,
      ),
    );
  });

  it('depends on the body and the secret and is not the plain hash', () => {
    const hash = keyedRequestHash(body, secret);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(keyedRequestHash({ ...body, outcome: 'FAIL' }, secret)).not.toBe(
      hash,
    );
    expect(keyedRequestHash(body, 'b'.repeat(32))).not.toBe(hash);
    expect(requestHash(body)).not.toBe(hash);
  });

  it('tells two dates apart and reads a date as its wire text', () => {
    const at = (value: unknown) => keyedRequestHash({ at: value }, secret);
    const other = new Date(Date.parse(instant) + 1);
    expect(at(new Date(instant))).toBe(at(instant));
    expect(at(other)).not.toBe(at(new Date(instant)));
  });
});
