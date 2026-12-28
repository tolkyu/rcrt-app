import { describe, expect, it } from 'vitest';
import type { PermissionCode } from '@/server/authz/permissions';
import { offerActions } from '@/server/domain/offer/actions';
import { offerExit } from '@/server/domain/offer/exit';
import type { OfferFacts, OfferStatus } from '@/server/domain/offer/model';
import { ALL_GRANTS, clock, facts, formed, lapsed, offer } from './fixtures';

const STATUSES: OfferStatus[] = [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
  'SUPERSEDED',
];

const history = STATUSES.map((status, index) =>
  offer(status, { id: status, versionNo: index + 1 }),
);

describe('offer exit', () => {
  it.each(['REJECTED', 'WITHDRAWN'] as const)(
    '%s keeps the accepted version',
    (to) => {
      expect(offerExit(history, to, clock)).toEqual(
        ['DRAFT', 'SENT', 'DECLINED', 'EXPIRED'].map((offerId) => ({
          type: 'superseded',
          offerId,
          cause: 'CLOSED',
          comment: null,
        })),
      );
    },
  );

  it('move back supersedes every version, accepted included', () => {
    expect(offerExit(history, 'POLYGRAPH', clock)).toEqual(
      STATUSES.slice(0, -1).map((offerId) => ({
        type: 'superseded',
        offerId,
        cause: 'MOVED_BACK',
        comment: null,
      })),
    );
  });

  it('records the expiry of a lapsed version first', () => {
    expect(
      offerExit([lapsed()], 'REJECTED', clock).map((write) => write.type),
    ).toEqual(['expired', 'superseded']);
  });

  it('writes nothing without offers', () => {
    expect(offerExit([], 'POLYGRAPH', clock)).toEqual([]);
  });
});

describe('offer actions', () => {
  const actions = (
    offers: readonly OfferFacts[],
    grants = ALL_GRANTS,
    overrides = {},
  ) => offerActions(offers, facts(overrides), grants, clock);

  it.each([
    ['none', [], ['CREATE']],
    ['draft', [offer('DRAFT')], ['EDIT', 'FORM_LETTER']],
    ['formed', [formed()], ['EDIT', 'FORM_LETTER', 'MARK_SENT']],
    ['sent', [offer('SENT')], ['REPLACE_SENT', 'ACCEPT', 'DECLINE']],
    ['lapsed', [lapsed()], ['NEW_VERSION']],
    ['accepted', [offer('ACCEPTED')], ['REPLACE_ACCEPTED']],
    ['declined', [offer('DECLINED')], ['NEW_VERSION']],
    ['superseded', [offer('SUPERSEDED')], ['NEW_VERSION']],
  ])('%s', (_name, offers, expected) => {
    expect(actions(offers)).toEqual(expected);
  });

  const hr = new Set<PermissionCode>(['offer.draft', 'offer.outcome.record']);

  it.each([
    ['formed', [formed()], ['EDIT']],
    ['sent', [offer('SENT')], ['ACCEPT', 'DECLINE']],
    ['accepted', [offer('ACCEPTED')], []],
    ['lapsed', [lapsed()], ['NEW_VERSION']],
  ])('HR on %s', (_name, offers, expected) => {
    expect(actions(offers, hr)).toEqual(expected);
  });

  it('offers nothing to readers or outside the stage', () => {
    expect(actions([offer('SENT')], new Set(['offer.read']))).toEqual([]);
    expect(actions([], ALL_GRANTS, { stage: 'PROBATION' })).toEqual([]);
  });

  it('follows the vacancy and Head HR facts', () => {
    const paused = { vacancyStatus: 'ON_HOLD' };
    expect(actions([offer('SENT')], ALL_GRANTS, paused)).toEqual([
      'REPLACE_SENT',
      'DECLINE',
    ]);
    expect(actions([offer('ACCEPTED')], ALL_GRANTS, paused)).toEqual([]);
    expect(
      actions([offer('DRAFT')], ALL_GRANTS, { verticalHasHeadHr: false }),
    ).toEqual(['EDIT']);
  });
});
