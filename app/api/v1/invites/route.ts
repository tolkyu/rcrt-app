import {
  createInviteResponseSchema,
  createInviteSchema,
} from '@/lib/schemas/auth';
import {
  ownInvitePageSchema,
  ownInviteQuerySchema,
} from '@/lib/schemas/invite';
import { inviteActor } from '@/server/authz/invite-scope';
import { defineRoute } from '@/server/http/route';
import { authDependencies } from '@/server/services/auth/app';
import { sendNewInvite } from '@/server/services/auth/invite-actions';
import { listOwnInvitePage } from '@/server/services/auth/invite-delegated';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/invites',
    operationId: 'listOwnInvites',
    hideUnless: (auth) => Boolean(inviteActor(auth)),
    summary: 'Invitations the caller sent with the delegated invite right',
    tags: ['Users'],
    query: ownInviteQuerySchema,
    response: ownInvitePageSchema,
    errors: [404],
  },
  (ctx, { query }) => listOwnInvitePage(ctx, query),
);

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/invites',
    operationId: 'createInvite',
    hideUnless: (auth) => Boolean(inviteActor(auth)),
    summary:
      'Invite a person with roles: Admin with aal2, or a Head with the invite right for the allowed role@vertical pairs',
    tags: ['Users'],
    body: createInviteSchema,
    response: createInviteResponseSchema,
    successStatus: 201,
    errors: [404, 409, 429],
  },
  (ctx, { body }) => sendNewInvite(authDependencies, ctx, body),
);
