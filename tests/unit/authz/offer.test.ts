import { describe, expect, it } from 'vitest';
import { can } from '@/server/authz/can';
import {
  PERMISSION_CODES,
  type PermissionCode,
} from '@/server/authz/permissions';
import type { ApplicationRef, BuiltinRole } from '@/server/authz/types';
import {
  application,
  appFacts,
  ECOMMERCE,
  ME,
  ROLE_COLUMNS,
  roleContext,
} from './fixtures';

type OfferPermission = Extract<PermissionCode, `offer.${string}`>;
const codes = PERMISSION_CODES.filter((code): code is OfferPermission =>
  code.startsWith('offer.'),
);
const reads = ['offer.read', 'offer.salary.read'] as const;

const allowed: Record<BuiltinRole, readonly OfferPermission[]> = {
  ADMIN: codes,
  HEAD_HR: [
    ...reads,
    'offer.file.read',
    'offer.draft',
    'offer.send',
    'offer.outcome.record',
  ],
  HR: [...reads, 'offer.file.read', 'offer.draft', 'offer.outcome.record'],
  HEAD_RECRUITER: reads,
  RECRUITER: reads,
  TEAM_LEAD: reads,
  FINANCE: [],
};

const mine = { ownerId: ME, sourcerId: ME, teamLeadId: ME };
const atOffer = { stage: 'OFFER', maxStageReached: 'OFFER' } as const;

describe('offer permissions by role [ADR-029 §8, Q-252, Q-253]', () => {
  it.each(ROLE_COLUMNS)('%s gets exactly its codes in its vertical', (role) => {
    const ctx = roleContext(role);
    const own: ApplicationRef = application({ ...atOffer, ...mine });
    for (const code of codes)
      expect(can(ctx, code, own), code).toBe(allowed[role].includes(code));
  });

  it.each(ROLE_COLUMNS)('%s reaches another vertical only as Admin', (role) => {
    const ctx = roleContext(role);
    const foreign: ApplicationRef = application({
      ...atOffer,
      verticalId: ECOMMERCE,
    });
    for (const code of codes)
      expect(can(ctx, code, foreign), code).toBe(role === 'ADMIN');
  });

  it.each(['HEAD_HR', 'HR'] as const)(
    'gives %s the draft terms and the letter only from «Поліграф»',
    (role) => {
      const ctx = roleContext(role);
      const before: ApplicationRef = {
        type: 'application',
        ...appFacts({
          stage: 'TL_INTERVIEW',
          maxStageReached: 'TL_INTERVIEW',
        }),
      };
      expect(can(ctx, 'offer.file.read', before)).toBe(false);
      expect(can(ctx, 'offer.file.read', application(atOffer))).toBe(true);
    },
  );

  it('withholds the Admin grant without a second factor', () => {
    expect(
      can(
        roleContext('ADMIN', 'aal1'),
        'offer.file.read',
        application(atOffer),
      ),
    ).toBe(false);
  });
});
