import { describe, expect, it } from 'vitest';
import {
  addToVacancyRefusal,
  chooseApplicationOwner,
  type AddToVacancyFacts,
  type OwnerFacts,
} from '../../../server/domain/pipeline/add-to-vacancy';

const facts: AddToVacancyFacts = {
  vacancyStatus: 'OPEN',
  vacancyVerticalId: 'gambling',
  candidateVerticalId: 'gambling',
  activeInGroup: false,
};

describe('add to vacancy guards [CAND-03-1, D142, CAND-06, ROUTE-06]', () => {
  it('lets an OPEN vacancy of the candidate vertical with no active application in the group through', () => {
    expect(addToVacancyRefusal(facts)).toBeNull();
  });

  it.each(['DRAFT', 'ON_HOLD', 'FILLED', 'CANCELLED'] as const)(
    'refuses a %s vacancy',
    (vacancyStatus) => {
      expect(addToVacancyRefusal({ ...facts, vacancyStatus })).toBe(
        'VACANCY_NOT_OPEN',
      );
    },
  );

  it('refuses a vacancy of another vertical', () => {
    expect(addToVacancyRefusal({ ...facts, vacancyVerticalId: 'crypto' })).toBe(
      'CANDIDATE_VERTICAL_MISMATCH',
    );
  });

  it('refuses a second active application in the routing group', () => {
    expect(addToVacancyRefusal({ ...facts, activeInGroup: true })).toBe(
      'ACTIVE_APPLICATION_IN_GROUP',
    );
  });

  it('reports the status first, then the vertical, then the group', () => {
    const all = {
      ...facts,
      vacancyStatus: 'ON_HOLD',
      vacancyVerticalId: 'crypto',
      activeInGroup: true,
    } as const;
    expect(addToVacancyRefusal(all)).toBe('VACANCY_NOT_OPEN');
    expect(addToVacancyRefusal({ ...all, vacancyStatus: 'OPEN' })).toBe(
      'CANDIDATE_VERTICAL_MISMATCH',
    );
  });
});

const owners: OwnerFacts = {
  sourcerId: 'sourcer',
  sourcerEligible: true,
  candidateOwnerId: 'owner',
  candidateOwnerEligible: true,
  requestedOwnerId: undefined,
  requestedOwnerEligible: false,
};

describe('application owner selection [CAND-03-1, D142, D148]', () => {
  it('takes the candidate sourcer while still eligible', () => {
    expect(chooseApplicationOwner(owners)).toEqual({
      kind: 'OWNER',
      ownerId: 'sourcer',
    });
  });

  it('falls back to the candidate owner when the sourcer is not eligible', () => {
    expect(
      chooseApplicationOwner({ ...owners, sourcerEligible: false }),
    ).toEqual({ kind: 'OWNER', ownerId: 'owner' });
  });

  it('refuses a named owner while a default exists, eligible or not', () => {
    for (const requestedOwnerEligible of [true, false])
      expect(
        chooseApplicationOwner({
          ...owners,
          requestedOwnerId: 'picked',
          requestedOwnerEligible,
        }),
      ).toEqual({ kind: 'REFUSED', code: 'not_allowed' });
  });

  it('asks the actor to pick when neither the sourcer nor the owner is eligible', () => {
    const none = {
      ...owners,
      sourcerEligible: false,
      candidateOwnerEligible: false,
    };
    expect(chooseApplicationOwner(none)).toEqual({
      kind: 'REFUSED',
      code: 'required',
    });
    expect(
      chooseApplicationOwner({
        ...none,
        requestedOwnerId: 'picked',
        requestedOwnerEligible: true,
      }),
    ).toEqual({ kind: 'OWNER', ownerId: 'picked' });
    expect(
      chooseApplicationOwner({ ...none, requestedOwnerId: 'picked' }),
    ).toEqual({ kind: 'REFUSED', code: 'not_eligible' });
  });
});
