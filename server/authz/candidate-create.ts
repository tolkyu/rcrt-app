import { ForbiddenError, NotFoundError } from '../http/errors';
import { can } from './can';
import type { AuthContext } from './context';
import type { VerticalId } from './types';

/** Who becomes sourcer (D51, D140): a global grant (Admin) never does, so its holder picks a recruiter; everyone else is the sourcer. */
export type SourcerMode = 'SELF' | 'PICK';

/** A vertical the caller cannot see is 404; one they see without a create grant is 403 (CAND-01). */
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
