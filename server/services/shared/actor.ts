import type { AuthContext } from '../../authz/context';
import { isAdminAssignment } from '../../authz/types';

export const actorOf = (auth: AuthContext) => ({
  userId: auth.userId,
  isAdmin: auth.assignments.some(isAdminAssignment),
});
