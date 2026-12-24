import { writeAudit } from '../audit';
import { invitePairs } from '../authz/invite-scope';
import type { RequestContext } from '../context/request-context';
import { appendEvent, USER_SUBJECT } from '../events';
import {
  revokeUncoveredDelegatedInvites,
  setInviteRightColumns,
} from '../repositories/invite-delegation';

export async function applyInviteRightLoss(
  ctx: RequestContext,
  input: {
    userId: string;
    rightOn: boolean;
    rolesAfter: readonly { role: string; verticalId: string | null }[];
    active: boolean;
  },
): Promise<{ revokedInvitations: number }> {
  if (!input.rightOn) return { revokedInvitations: 0 };
  const remaining = input.active ? invitePairs(input.rolesAfter) : [];
  if (remaining.length === 0) {
    await setInviteRightColumns(ctx.db, input.userId, null);
    await appendEvent(ctx.db, ctx, {
      type: 'user.invite_right_removed',
      subjectType: USER_SUBJECT,
      subjectId: input.userId,
      payload: {},
    });
    await writeAudit(ctx.db, ctx, {
      action: 'user.invite_right_removed',
      entityType: 'user',
      entityId: input.userId,
      before: { canInvite: true },
      after: { canInvite: false },
    });
  }
  const revoked = await revokeUncoveredDelegatedInvites(ctx.db, {
    inviterId: input.userId,
    remaining,
    revokedBy: ctx.auth.userId,
    now: ctx.clock.now(),
  });
  for (const invite of revoked) {
    await appendEvent(ctx.db, ctx, {
      type: 'user.invite_revoked',
      subjectType: USER_SUBJECT,
      subjectId: invite.userId,
      payload: { inviteId: invite.id, reason: 'INVITE_RIGHT_ENDED' },
    });
    await writeAudit(ctx.db, ctx, {
      action: 'user.invite_revoked',
      entityType: 'user',
      entityId: invite.userId,
      details: {
        inviteId: invite.id,
        reason: 'INVITE_RIGHT_ENDED',
        inviterId: input.userId,
      },
    });
  }
  return { revokedInvitations: revoked.length };
}
