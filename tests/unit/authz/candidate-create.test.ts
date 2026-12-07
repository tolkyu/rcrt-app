import { describe, expect, it } from 'vitest';
import {
  authorizeCandidateCreate,
  resolveSourcer,
} from '@/server/authz/candidate-create';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/server/http/errors';
import {
  contextFor,
  CRYPTO,
  GAMBLING,
  ME,
  OTHER,
  roleContext,
} from './fixtures';

describe('candidate creation authz [CAND-01, D51, D140, PRD §2.3]', () => {
  it.each([
    ['ADMIN', 'PICK'],
    ['HEAD_RECRUITER', 'SELF'],
    ['RECRUITER', 'SELF'],
  ] as const)('%s may create in the vertical; sourcer mode %s', (role, mode) =>
    expect(authorizeCandidateCreate(roleContext(role), GAMBLING)).toBe(mode),
  );

  it.each(['HEAD_HR', 'HR', 'TEAM_LEAD'] as const)(
    '%s sees the vertical but may not create: 403',
    (role) =>
      expect(() =>
        authorizeCandidateCreate(roleContext(role), GAMBLING),
      ).toThrow(ForbiddenError),
  );

  it('Finance and a role of another vertical get 404', () => {
    expect(() =>
      authorizeCandidateCreate(roleContext('FINANCE'), GAMBLING),
    ).toThrow(NotFoundError);
    for (const role of ['HEAD_RECRUITER', 'RECRUITER'] as const)
      expect(
        () => authorizeCandidateCreate(roleContext(role), CRYPTO),
        role,
      ).toThrow(NotFoundError);
  });

  it('an Admin withheld at aal1 holds no global grant, so it creates nothing', () => {
    expect(() =>
      authorizeCandidateCreate(roleContext('ADMIN', 'aal1'), GAMBLING),
    ).toThrow(NotFoundError);
  });

  it('a Recruiter of one vertical who is HR in another is refused the second with 403', () => {
    const auth = contextFor([
      { role: 'RECRUITER', verticalId: GAMBLING },
      { role: 'HR', verticalId: CRYPTO },
    ]);
    expect(authorizeCandidateCreate(auth, GAMBLING)).toBe('SELF');
    expect(() => authorizeCandidateCreate(auth, CRYPTO)).toThrow(
      ForbiddenError,
    );
  });

  it('an Admin who also is a Recruiter still picks the sourcer', () => {
    const auth = contextFor([
      { role: 'ADMIN', verticalId: null },
      { role: 'RECRUITER', verticalId: GAMBLING },
    ]);
    expect(authorizeCandidateCreate(auth, GAMBLING)).toBe('PICK');
  });
});

describe('sourcer resolution [D51, D140]', () => {
  const errors = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      if (error instanceof ValidationError) return error.errors;
      throw error;
    }
    return null;
  };

  it('makes the creator the sourcer and refuses a sent sourcerId', () => {
    expect(resolveSourcer('SELF', ME, undefined)).toBe(ME);
    expect(errors(() => resolveSourcer('SELF', ME, OTHER))).toEqual([
      { path: 'body.sourcerId', code: 'not_allowed' },
    ]);
    expect(errors(() => resolveSourcer('SELF', ME, ME))).toEqual([
      { path: 'body.sourcerId', code: 'not_allowed' },
    ]);
  });

  it('makes an Admin name another user and never themselves', () => {
    expect(resolveSourcer('PICK', ME, OTHER)).toBe(OTHER);
    expect(errors(() => resolveSourcer('PICK', ME, undefined))).toEqual([
      { path: 'body.sourcerId', code: 'required' },
    ]);
    expect(errors(() => resolveSourcer('PICK', ME, ME))).toEqual([
      { path: 'body.sourcerId', code: 'not_eligible' },
    ]);
  });
});
