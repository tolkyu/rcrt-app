import {
  userInviteActionSchema,
  userInviteRevokedSchema,
  userParamsSchema,
} from '@/lib/schemas/user';
import { inviteActor } from '@/server/authz/invite-scope';
import { defineRoute } from '@/server/http/route';
import { revokeAnyInvite } from '@/server/services/auth/invite-actions';

export const runtime = 'nodejs';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/users/{userId}/invite/revoke',
    operationId: 'revokeUserInvite',
    hideUnless: (auth) => Boolean(inviteActor(auth)),
    summary:
      'Revoke the pending or expired invite; its link stops working (Admin with aal2, or the inviter)',
    tags: ['Users'],
    params: userParamsSchema,
    body: userInviteActionSchema,
    response: userInviteRevokedSchema,
    errors: [404, 409],
  },
  (ctx, { params }) => revokeAnyInvite(ctx, params.userId),
);
