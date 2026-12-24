import {
  inviteRightUpdatedSchema,
  updateInviteRightSchema,
  userParamsSchema,
} from '@/lib/schemas/user';
import { defineRoute } from '@/server/http/route';
import { setInviteRight } from '@/server/services/user-invite-right';

export const runtime = 'nodejs';
export const PUT = defineRoute(
  {
    method: 'PUT',
    path: '/users/{userId}/invite-right',
    operationId: 'setUserInviteRight',
    permission: 'settings.users.manage',
    summary:
      'Switch the invite right of a Head on or off; switching off revokes their pending invitations (Admin with aal2)',
    tags: ['Users'],
    params: userParamsSchema,
    body: updateInviteRightSchema,
    response: inviteRightUpdatedSchema,
    errors: [404, 409],
  },
  (ctx, { params, body }) => setInviteRight(ctx, params.userId, body),
);
