import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HISTORY_EVENT_TYPES } from '@/lib/candidate-history';
import { VACANCY_HISTORY_EVENT_TYPES } from '@/lib/vacancy-history-types';
import { appendEvent, EVENT_PAYLOADS, type EventDraft } from '@/server/events';

const ref = { offerId: randomUUID(), versionNo: 1 };
const terms = { ...ref, salaryOutsideRange: true };
const recipientUserIds = [randomUUID()];
const addressed = { ...ref, recipientUserIds };

const payloads = {
  'offer.drafted': { ...terms, recipientUserIds },
  'offer.updated': terms,
  'offer.letter_prepared': ref,
  'offer.sent': addressed,
  'offer.accepted': addressed,
  'offer.declined': addressed,
  'offer.expired': addressed,
  'offer.superseded': addressed,
} as const;
type Type = keyof typeof payloads;
const types = Object.keys(payloads) as Type[];

describe('offer events [OFFER-01..05, ADR-029 §9]', () => {
  it('lists every offer event', () => {
    expect(
      Object.keys(EVENT_PAYLOADS)
        .filter((type) => type.startsWith('offer.'))
        .sort(),
    ).toEqual([...types].sort());
  });

  it.each(types)('%s refuses salary, terms and decline text', (type) => {
    const schema = EVENT_PAYLOADS[type];
    expect(schema.parse(payloads[type])).toEqual(payloads[type]);
    for (const extra of [
      { salary: '100000' },
      { amountMinor: '100000' },
      { currency: 'USD' },
      { terms: {} },
      { additionalTerms: 'x' },
      { startDate: '2027-01-14' },
      { comment: 'x' },
      { declineComment: 'x' },
      { reasonCode: 'SALARY_MISMATCH' },
    ])
      expect(schema.safeParse({ ...payloads[type], ...extra }).success).toBe(
        false,
      );
    expect(schema.safeParse({ ...payloads[type], versionNo: 0 }).success).toBe(
      false,
    );
  });

  it.each(['offer.drafted', 'offer.updated'] as const)(
    '%s requires the range flag',
    (type) => {
      expect(EVENT_PAYLOADS[type].safeParse(ref).success).toBe(false);
    },
  );

  it.each(types.filter((t) => t !== 'offer.drafted' && t !== 'offer.updated'))(
    '%s refuses the range flag',
    (type) => {
      expect(EVENT_PAYLOADS[type].safeParse(terms).success).toBe(false);
    },
  );

  it.each(['offer.updated', 'offer.letter_prepared'] as const)(
    '%s has no addressees',
    (type) => {
      expect(
        EVENT_PAYLOADS[type].safeParse({
          ...payloads[type],
          recipientUserIds,
        }).success,
      ).toBe(false);
    },
  );

  it.each<Pick<EventDraft, 'pii' | 'sensitivity'>>([
    { pii: { comment: 'x' } },
    { pii: { salary: '100000' } },
    { sensitivity: 'SALARY' },
  ])('refuses %o before any write', async (extra) => {
    for (const type of types)
      await expect(
        appendEvent(undefined as never, undefined as never, {
          type,
          subjectType: 'offer',
          subjectId: ref.offerId,
          payload: payloads[type],
          ...extra,
        }),
      ).rejects.toThrow('is GENERAL');
  });

  it('is shown in the candidate timeline and not in the vacancy timeline', () => {
    const offered = (list: readonly string[]) =>
      list.filter((type) => type.startsWith('offer.'));
    expect(offered(HISTORY_EVENT_TYPES)).toEqual(types);
    expect(offered(VACANCY_HISTORY_EVENT_TYPES)).toEqual([]);
  });
});
