import { describe, expect, it } from 'vitest';
import { STAGES } from '@/server/authz/types';
import { fixedClock } from '@/server/domain/clock';
import { offerExpiry } from '@/server/domain/offer/expiry';
import type { OfferStatus } from '@/server/domain/offer/model';
import { clock, lapsed, NOW, offer } from './fixtures';

const expired = { type: 'expired', offerId: 'offer-1', expiredAt: NOW };

describe('offer expiry [OFFER-03, D11]', () => {
  it('expires the latest sent version with a past term', () => {
    expect(offerExpiry([lapsed()], 'offer-1', 'OFFER', clock)).toEqual(expired);
  });

  it('starts exactly at the end of the term', () => {
    const sent = offer('SENT');
    const end = sent.term!.validUntil.getTime();
    const at = (time: number) =>
      offerExpiry([sent], 'offer-1', 'OFFER', fixedClock(new Date(time)));
    expect(at(end - 1)).toBeNull();
    expect(at(end)).toMatchObject({ type: 'expired' });
  });

  it.each<OfferStatus>([
    'DRAFT',
    'ACCEPTED',
    'DECLINED',
    'EXPIRED',
    'SUPERSEDED',
  ])('leaves a %s version', (status) => {
    expect(offerExpiry([offer(status)], 'offer-1', 'OFFER', clock)).toBeNull();
  });

  it.each(STAGES.filter((stage) => stage !== 'OFFER'))(
    'leaves the version at %s',
    (stage) => {
      expect(offerExpiry([lapsed()], 'offer-1', stage, clock)).toBeNull();
    },
  );

  it('leaves a version that a newer one replaced, in any order', () => {
    const newer = offer('DRAFT', { id: 'offer-2', versionNo: 2 });
    expect(
      offerExpiry([newer, lapsed()], 'offer-1', 'OFFER', clock),
    ).toBeNull();
    expect(
      offerExpiry([lapsed(), newer], 'offer-1', 'OFFER', clock),
    ).toBeNull();
  });

  it('finds nothing without versions', () => {
    expect(offerExpiry([], 'offer-1', 'OFFER', clock)).toBeNull();
  });
});
