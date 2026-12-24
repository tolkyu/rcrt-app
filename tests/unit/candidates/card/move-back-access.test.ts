import { describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../../../server/authz/context';
import type { Stage, UserId } from '../../../../server/authz/types';
import { moveBackEndsAccess } from '../../../../server/services/candidate-card-pipeline';

type Role = Parameters<typeof buildAuthContext>[0]['roles'][number]['role'];

const ME = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const VERTICAL = '00000000-0000-4000-8000-000000000003';

const auth = (roles: readonly Role[]) =>
  buildAuthContext({
    userId: ME as UserId,
    roles: roles.map((role) => ({
      role,
      verticalId: role === 'ADMIN' ? null : VERTICAL,
    })),
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });

const application = (ownerId: string) => ({
  id: '00000000-0000-4000-8000-000000000004',
  verticalId: VERTICAL,
  stage: 'POLYGRAPH' as const,
  sourcerId: OTHER,
  teamLeadId: OTHER,
  owner: { id: ownerId },
});

describe('access after a move back [PIPE-08, ADR-025 §6]', () => {
  const cases: readonly [string, readonly Role[], string, Stage, boolean][] = [
    ['Head HR', ['HEAD_HR'], OTHER, 'TL_INTERVIEW', true],
    [
      'Head HR who owns it',
      ['HEAD_HR', 'RECRUITER'],
      ME,
      'TL_INTERVIEW',
      false,
    ],
    ['Head Recruiter', ['HEAD_RECRUITER'], OTHER, 'TL_INTERVIEW', false],
    ['Admin', ['ADMIN'], OTHER, 'TL_INTERVIEW', false],
    ['Head Recruiter', ['HEAD_RECRUITER'], OTHER, 'SUBMITTED_TO_TL', false],
  ];

  it.each(cases)('%s to %s', (_name, roles, ownerId, to, expected) => {
    expect(moveBackEndsAccess(auth(roles), application(ownerId), to)).toBe(
      expected,
    );
  });
});
