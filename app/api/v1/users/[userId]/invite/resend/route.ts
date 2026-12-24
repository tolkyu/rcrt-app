import {
  userInviteActionSchema,
  userInviteSentSchema,
  userParamsSchema,
} from '@/lib/schemas/user';
import { inviteActor } from '@/server/authz/invite-scope';
import { defineRoute } from '@/server/http/route';
import { authDependencies } from '@/server/services/auth/app';
import { resendAnyInvite } from '@/server/services/auth/invite-actions';

export const runtime = 'nodejs';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/users/{userId}/invite/resend',
    operationId: 'resendUserInvite',
    hideUnless: (auth) => Boolean(inviteActor(auth)),
    summary:
      'Resend the pending or expired invite: new 72 h link, the previous one stops working (Admin with aal2, or the inviter)',
    tags: ['Users'],
    params: userParamsSchema,
    body: userInviteActionSchema,
    response: userInviteSentSchema,
    errors: [404, 409, 429],
  },
  (ctx, { params }) => resendAnyInvite(authDependencies, ctx, params.userId),
);
