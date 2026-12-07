import { ForbiddenError, NotFoundError, ValidationError } from '../http/errors';
import { can } from './can';
import type { AuthContext } from './context';
import type { UserId, VerticalId } from './types';

export type SourcerMode = 'SELF' | 'PICK';

export function authorizeCandidateCreate(
  auth: AuthContext,
  verticalId: VerticalId,
): SourcerMode {
  const vertical = { type: 'vertical', id: verticalId } as const;
  if (!can(auth, 'vertical.read', vertical)) throw new NotFoundError();
  if (!can(auth, 'candidate.create', vertical)) throw new ForbiddenError();
  return (auth.grants.get('candidate.create') ?? []).some(
    (grant) => grant.scope.kind === 'GLOBAL',
  )
    ? 'PICK'
    : 'SELF';
}

export function resolveSourcer(
  mode: SourcerMode,
  creatorId: UserId,
  sourcerId: string | undefined,
): string {
  if (mode === 'SELF') {
    if (sourcerId !== undefined)
      throw new ValidationError([
        { path: 'body.sourcerId', code: 'not_allowed' },
      ]);
    return creatorId;
  }
  if (sourcerId === undefined)
    throw new ValidationError([{ path: 'body.sourcerId', code: 'required' }]);
  if (sourcerId === creatorId)
    throw new ValidationError([
      { path: 'body.sourcerId', code: 'not_eligible' },
    ]);
  return sourcerId;
}
