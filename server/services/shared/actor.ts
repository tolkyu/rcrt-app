import type { AuthContext } from '../../authz/context';

export const actorOf = (auth: AuthContext) => ({
  userId: auth.userId,
  isAdmin: auth.assignments.some(({ role }) => role === 'ADMIN'),
});
