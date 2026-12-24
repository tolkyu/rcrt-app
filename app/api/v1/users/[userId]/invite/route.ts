import {
  userInviteActionSchema,
  userInviteSentSchema,
  userParamsSchema,
} from '@/lib/schemas/user';
import { inviteActor } from '@/server/authz/invite-scope';
import { defineRoute } from '@/server/http/route';
import { authDependencies } from '@/server/services/auth/app';
import { reinviteAny } from '@/server/services/auth/invite-actions';

export const runtime = 'nodejs';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/users/{userId}/invite',
    operationId: 'reinviteUser',
    hideUnless: (auth) => Boolean(inviteActor(auth)),
    summary:
      'Invite again after a revoked invite: new 72 h link with the current roles (Admin with aal2, or the inviter after own revocation, D70)',
    tags: ['Users'],
    params: userParamsSchema,
    body: userInviteActionSchema,
    response: userInviteSentSchema,
    successStatus: 201,
    errors: [404, 409, 429],
  },
  (ctx, { params }) => reinviteAny(authDependencies, ctx, params.userId),
);
