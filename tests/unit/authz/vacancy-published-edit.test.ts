import { describe, expect, it } from 'vitest';
import { PUBLISHED_VACANCY_COLUMNS } from '@/lib/schemas/vacancy-published-edit';
import { canEditPublishedVacancyField } from '@/server/authz/vacancy-published-edit';
import {
  contextFor,
  CRYPTO,
  GAMBLING,
  ME,
  OTHER,
  roleContext,
} from './fixtures';

const common = [
  'title',
  'headcount',
  'seniority',
  'workFormat',
  'employmentType',
  'location',
  'salaryMinMinor',
  'salaryMaxMinor',
  'salaryCurrency',
];
const own = { verticalId: GAMBLING, teamLeadId: ME };
describe('published field × grant matrix [D75,D78,D115,D134]', () => {
  it.each([
    ['ADMIN', [...common, 'positionId', 'probationDays']],
    ['HEAD_RECRUITER', [...common, 'positionId']],
    ['TEAM_LEAD', common],
    ['HEAD_HR', ['probationDays']],
    ['RECRUITER', []],
    ['HR', []],
    ['FINANCE', []],
  ] as const)('%s has exactly the allowed fields', (role, expected) => {
    for (const field of PUBLISHED_VACANCY_COLUMNS)
      expect(
        canEditPublishedVacancyField(roleContext(role), own, field),
        field,
      ).toBe(expected.some((value) => value === field));
  });
  it('does not confer own rights from creator/assignment and binds every grant to its vertical', () => {
    expect(
      canEditPublishedVacancyField(
        roleContext('TEAM_LEAD'),
        { ...own, teamLeadId: OTHER },
        'title',
      ),
    ).toBe(false);
    for (const role of ['HEAD_RECRUITER', 'HEAD_HR', 'TEAM_LEAD'] as const)
      for (const field of PUBLISHED_VACANCY_COLUMNS)
        expect(
          canEditPublishedVacancyField(
            roleContext(role),
            { ...own, verticalId: CRYPTO },
            field,
          ),
        ).toBe(false);
  });
  it('withholds Admin at aal1, retains independent mixed-role grants and self-assigned Head rights', () => {
    for (const field of PUBLISHED_VACANCY_COLUMNS)
      expect(
        canEditPublishedVacancyField(roleContext('ADMIN', 'aal1'), own, field),
      ).toBe(false);
    const mixed = contextFor(
      [
        { role: 'ADMIN', verticalId: null },
        { role: 'TEAM_LEAD', verticalId: GAMBLING },
        { role: 'HEAD_HR', verticalId: GAMBLING },
      ],
      'aal1',
    );
    expect(canEditPublishedVacancyField(mixed, own, 'title')).toBe(true);
    expect(canEditPublishedVacancyField(mixed, own, 'probationDays')).toBe(
      true,
    );
    expect(canEditPublishedVacancyField(mixed, own, 'positionId')).toBe(false);
    const selfAssignedHead = contextFor([
      { role: 'HEAD_RECRUITER', verticalId: GAMBLING },
      { role: 'RECRUITER', verticalId: GAMBLING },
    ]);
    expect(
      canEditPublishedVacancyField(selfAssignedHead, own, 'positionId'),
    ).toBe(true);
    expect(
      canEditPublishedVacancyField(selfAssignedHead, own, 'probationDays'),
    ).toBe(false);
  });
});
