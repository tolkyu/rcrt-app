import { invitePairs, withinPairs } from '@/server/authz/invite-scope';
import type { DbExecutor } from '@/server/db';
import { listCurrentRoles } from '@/server/repositories/auth';
import { findInviterRight } from '@/server/repositories/invite-delegation';

export async function currentInviterPairs(
  db: DbExecutor,
  inviterId: string,
  lock: 'share' | 'none' = 'none',
) {
  const inviter = await findInviterRight(db, inviterId, lock);
  if (!inviter?.isActive || !inviter.inviteRightGrantedAt) return [];
  return invitePairs(await listCurrentRoles(db, inviterId));
}

export async function inviterStillCovers(
  db: DbExecutor,
  invite: {
    invitedBy: string;
    sentRoles: readonly { role: string; verticalId: string | null }[];
  },
  lock = false,
) {
  const pairs = await currentInviterPairs(
    db,
    invite.invitedBy,
    lock ? 'share' : 'none',
  );
  return withinPairs(invite.sentRoles, pairs);
}
