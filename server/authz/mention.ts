import { CLOSED_APPLICATION_STAGES } from '../../lib/interview-options';
import { can } from './can';
import {
  buildAuthContext,
  type AuthContext,
  type StoredAssignment,
} from './context';
import {
  BUILTIN_ROLE_CODES,
  isAdminAssignment,
  isTeamLeadAssignment,
  type ApplicationRef,
  type BuiltinRole,
  type Stage,
  type UserId,
} from './types';

export interface MentionTarget extends Omit<
  ApplicationRef,
  'type' | 'splitRecipientIds'
> {
  readonly candidateVerticalId: string;
}

export interface MentionUser {
  readonly id: string;
  readonly isActive: boolean;
  readonly activatedAt: Date | null;
  readonly roles: readonly StoredAssignment[];
}

export const primaryRole = (roles: readonly string[]): BuiltinRole | null =>
  BUILTIN_ROLE_CODES.find((code) => roles.includes(code)) ?? null;

export const isClosedStage = (stage: Stage): boolean =>
  CLOSED_APPLICATION_STAGES.some((closed) => closed === stage);

export function mentionableRole(
  author: AuthContext,
  target: MentionTarget,
  user: MentionUser,
): BuiltinRole | null {
  if (user.id === author.userId || !user.isActive || !user.activatedAt)
    return null;
  const roles = user.roles.filter(
    (role) => role.verticalId === null || role.verticalId === target.verticalId,
  );
  if (
    target.candidateVerticalId !== target.verticalId &&
    !roles.some(isAdminAssignment)
  )
    return null;
  const reads = (held: readonly StoredAssignment[]) =>
    can(
      buildAuthContext({
        userId: user.id as UserId,
        roles: held,
        aal: 'aal2',
        timezone: author.timezone,
      }),
      'application.read',
      { ...target, type: 'application', splitRecipientIds: [] },
    );
  if (!reads(roles)) return null;
  if (
    isClosedStage(target.stage) &&
    !reads(roles.filter((role) => !isTeamLeadAssignment(role)))
  )
    return null;
  return primaryRole(roles.map((role) => role.role));
}
