import { inviteActor } from '@/server/authz/invite-scope';
import type { RequestContext } from '@/server/context/request-context';
import type { AuthDependencies } from './deps';
import { createInvite } from './invite';
import {
  createDelegatedInvite,
  reinviteDelegated,
  resendDelegatedInvite,
  revokeDelegatedInvite,
} from './invite-delegated';
import { reinviteUser, resendInvite, revokeInvite } from './invite-manage';

export const sendNewInvite = async (
  deps: AuthDependencies,
  ctx: RequestContext,
  input: Parameters<typeof createInvite>[2],
) =>
  inviteActor(ctx.auth) === 'MANAGE'
    ? createInvite(deps, ctx, input)
    : createDelegatedInvite(deps, ctx, input);

export const resendAnyInvite = async (
  deps: AuthDependencies,
  ctx: RequestContext,
  userId: string,
) =>
  inviteActor(ctx.auth) === 'MANAGE'
    ? resendInvite(deps, ctx, userId)
    : resendDelegatedInvite(deps, ctx, userId);

export const revokeAnyInvite = async (ctx: RequestContext, userId: string) =>
  inviteActor(ctx.auth) === 'MANAGE'
    ? revokeInvite(ctx, userId)
    : revokeDelegatedInvite(ctx, userId);

export const reinviteAny = async (
  deps: AuthDependencies,
  ctx: RequestContext,
  userId: string,
) =>
  inviteActor(ctx.auth) === 'MANAGE'
    ? reinviteUser(deps, ctx, userId)
    : reinviteDelegated(deps, ctx, userId);
