import { describe, expect, it } from 'vitest';
import { pendingWarnings } from '@/server/domain/routing/warnings';

const clock = { now: () => new Date('2027-07-09T12:00:00Z') };
const rejectedAt = new Date('2027-01-11T10:00:00Z');
const facts = {
  teamLeadId: 'lead',
  rejections: [{ teamLeadId: 'lead', rejectedAt }],
  cooldownDays: 180,
  activeElsewhere: false,
  acknowledged: [],
};

describe('pendingWarnings [ROUTE-06, D216]', () => {
  it('warns through the last cooldown day and stops on the next one', () => {
    expect(pendingWarnings(facts, clock)).toEqual([
      { code: 'TL_REJECTED_RECENTLY', rejectedOn: '2027-01-11' },
    ]);
    expect(
      pendingWarnings(facts, {
        now: () => new Date('2027-07-10T12:00:00Z'),
      }),
    ).toEqual([]);
  });

  it('dates the latest rejection of this Team Lead only, in Kyiv', () => {
    expect(
      pendingWarnings(
        {
          ...facts,
          rejections: [
            { teamLeadId: 'lead', rejectedAt },
            {
              teamLeadId: 'lead',
              rejectedAt: new Date('2027-03-01T23:30:00Z'),
            },
            {
              teamLeadId: 'other',
              rejectedAt: new Date('2027-04-01T10:00:00Z'),
            },
          ],
        },
        clock,
      ),
    ).toEqual([{ code: 'TL_REJECTED_RECENTLY', rejectedOn: '2027-03-02' }]);
  });

  it('says nothing about another Team Lead or a vacancy without one', () => {
    expect(pendingWarnings({ ...facts, teamLeadId: 'other' }, clock)).toEqual(
      [],
    );
    expect(pendingWarnings({ ...facts, teamLeadId: null }, clock)).toEqual([]);
  });

  it('keeps the order and drops what the caller confirmed', () => {
    const both = { ...facts, activeElsewhere: true };
    expect(pendingWarnings(both, clock).map((row) => row.code)).toEqual([
      'TL_REJECTED_RECENTLY',
      'ACTIVE_IN_OTHER_GROUP',
    ]);
    expect(
      pendingWarnings(
        { ...both, acknowledged: ['TL_REJECTED_RECENTLY'] },
        clock,
      ),
    ).toEqual([{ code: 'ACTIVE_IN_OTHER_GROUP' }]);
    expect(
      pendingWarnings(
        {
          ...both,
          acknowledged: ['TL_REJECTED_RECENTLY', 'ACTIVE_IN_OTHER_GROUP'],
        },
        clock,
      ),
    ).toEqual([]);
  });
});
