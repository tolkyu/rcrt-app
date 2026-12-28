import { describe, expect, it } from 'vitest';
import { fixedClock } from '@/server/domain/clock';
import { effectiveStatus, latestOffer } from '@/server/domain/offer/model';
import { salaryOutsideRange } from '@/server/domain/offer/salary';
import { validity } from '@/server/domain/offer/validity';
import {
  listedOffers,
  offerTermsVisible,
  offerViewState,
} from '@/server/domain/offer/view';
import { clock, lapsed, offer, term } from './fixtures';

describe('offer validity', () => {
  it.each([
    ['winter', '2027-02-08', '2027-02-13', '2027-02-13T22:00:00.000Z'],
    ['summer change', '2027-03-25', '2027-03-30', '2027-03-30T21:00:00.000Z'],
    ['winter change', '2027-10-28', '2027-11-02', '2027-11-02T22:00:00.000Z'],
    ['last summer day', '2027-10-25', '2027-10-30', '2027-10-30T21:00:00.000Z'],
    ['year end', '2026-12-29', '2027-01-03', '2027-01-03T22:00:00.000Z'],
    ['leap day', '2028-02-24', '2028-02-29', '2028-02-29T22:00:00.000Z'],
  ])('%s', (_name, letterDate, validThrough, until) => {
    const result = validity(letterDate, 5);
    expect(result.validThrough).toBe(validThrough);
    expect(result.validUntil.toISOString()).toBe(until);
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses %s days', (days) => {
    expect(() => validity('2027-02-08', days)).toThrow(RangeError);
  });

  it.each(['', '2027-02-30', '08.02.2027'])('refuses date %j', (date) => {
    expect(() => validity(date, 5)).toThrow('INVALID_KYIV_DATE');
  });

  it('is live until the exclusive Kyiv midnight', () => {
    const sent = offer('SENT', { term: term('2027-02-08') });
    const at = (iso: string) => effectiveStatus(sent, new Date(iso));
    expect(at('2027-02-13T21:59:59.999Z')).toBe('SENT');
    expect(at('2027-02-13T22:00:00.000Z')).toBe('EXPIRED');
  });

  it.each(['DRAFT', 'ACCEPTED', 'DECLINED', 'SUPERSEDED'] as const)(
    'never expires %s',
    (status) => {
      const old = offer(status, { term: term('2027-01-01') });
      expect(effectiveStatus(old, clock.now())).toBe(status);
    },
  );
});

describe('salary range', () => {
  const range = { minMinor: 100n, maxMinor: 200n, currency: 'USD' };

  it.each([
    ['MONTH', 99n, true],
    ['MONTH', 100n, false],
    ['MONTH', 200n, false],
    ['MONTH', 201n, true],
    ['YEAR', 1199n, true],
    ['YEAR', 1200n, false],
    ['YEAR', 2400n, false],
    ['YEAR', 2401n, true],
  ] as const)('%s %s outside: %s', (period, amountMinor, expected) => {
    expect(
      salaryOutsideRange({ amountMinor, currency: 'USD', period }, range),
    ).toBe(expected);
  });

  const amount = {
    amountMinor: 1n,
    currency: 'USD',
    period: 'MONTH',
  } as const;

  it.each([
    ['another currency', { ...range, currency: 'EUR' }, false],
    ['no currency', { ...range, currency: null }, false],
    ['no bounds', { ...range, minMinor: null, maxMinor: null }, false],
    ['only max', { ...range, minMinor: null }, false],
    ['only min', { ...range, maxMinor: null }, true],
  ])('%s', (_name, bounds, expected) => {
    expect(salaryOutsideRange(amount, bounds)).toBe(expected);
  });
});

describe('offer view', () => {
  const sent = offer('SUPERSEDED');
  const draft = offer('DRAFT', { id: 'offer-2', versionNo: 2 });

  it('takes the highest version in any order', () => {
    expect(latestOffer([draft, sent])).toBe(draft);
    expect(latestOffer([sent, draft])).toBe(draft);
    expect(latestOffer([])).toBeNull();
  });

  it.each([
    [[], true, 'NONE'],
    [[], false, 'NONE'],
    [[sent, draft], true, 'DRAFT'],
    [[sent, draft], false, 'PREPARING'],
    [[lapsed()], false, 'EXPIRED'],
    [[offer('ACCEPTED')], false, 'ACCEPTED'],
  ] as const)('state %#', (offers, readsDrafts, expected) => {
    expect(offerViewState(offers, readsDrafts, fixedClock(clock.now()))).toBe(
      expected,
    );
  });

  it('hides drafts and never-sent terms from other readers', () => {
    const neverSent = offer('SUPERSEDED', { sentAt: null });
    expect(listedOffers([sent, draft], false)).toEqual([sent]);
    expect(listedOffers([sent, draft], true)).toEqual([sent, draft]);
    expect(offerTermsVisible(neverSent, false)).toBe(false);
    expect(offerTermsVisible(neverSent, true)).toBe(true);
    expect(offerTermsVisible(sent, false)).toBe(true);
  });
});
