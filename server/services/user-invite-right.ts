import {
  updateInviteRightSchema,
  type InviteRightUpdated,
  type UpdateInviteRightInput,
} from '../../lib/schemas/user';
import { writeAudit } from '../audit';
import { requirePermission } from '../authz/can';
import { invitePairs } from '../authz/invite-scope';
import type { RequestContext } from '../context/request-context';
import { appendEvent, USER_SUBJECT } from '../events';
import { ConflictError, NotFoundError, ValidationError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  lockCurrentRoles,
  lockPendingInvite,
  lockUser,
} from '../repositories/auth';
import { setInviteRightColumns } from '../repositories/invite-delegation';
import { bumpUserVersion } from '../repositories/user-roles';
import { applyInviteRightLoss } from './invite-right-loss';

export async function setInviteRight(
  ctx: RequestContext,
  rawUserId: string,
  input: UpdateInviteRightInput,
): Promise<InviteRightUpdated> {
  requirePermission(ctx.auth, 'settings.users.manage');
  const userId = uuidOf(rawUserId);
  if (!userId) throw new NotFoundError();
  const { enabled, expectedVersion } = updateInviteRightSchema.parse(input);
  const now = ctx.clock.now();
  return ctx.db.transaction(async (tx) => {
    await lockPendingInvite(tx, userId);
    const user = await lockUser(tx, userId);
    if (!user) throw new NotFoundError();
    if (user.version !== expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (!user.isActive) throw new ConflictError('USER_DEACTIVATED');
    const rightOn = user.inviteRightGrantedAt !== null;
    if (rightOn === enabled)
      throw new ValidationError(
        [{ path: 'body.enabled', code: 'unchanged' }],
        'INVITE_RIGHT_UNCHANGED',
      );
    const write = { ...ctx, db: tx };
    let revokedInvitations = 0;
    if (enabled) {
      const roles = await lockCurrentRoles(tx, userId);
      if (invitePairs(roles).length === 0)
        throw new ConflictError('INVITE_RIGHT_NOT_ELIGIBLE');
      await setInviteRightColumns(tx, userId, { by: ctx.auth.userId, at: now });
      await appendEvent(tx, write, {
        type: 'user.invite_right_granted',
        subjectType: USER_SUBJECT,
        subjectId: userId,
        payload: {},
      });
      await writeAudit(tx, write, {
        action: 'user.invite_right_granted',
        entityType: 'user',
        entityId: userId,
        before: { canInvite: false },
        after: { canInvite: true },
      });
    } else {
      ({ revokedInvitations } = await applyInviteRightLoss(write, {
        userId,
        rightOn,
        rolesAfter: [],
        active: true,
      }));
    }
    const version = await bumpUserVersion(tx, userId, now);
    return { version, enabled, revokedInvitations };
  });
}
