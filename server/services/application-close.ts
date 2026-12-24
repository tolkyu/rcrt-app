import type {
  ApplicationDto,
  RejectApplicationInput,
  WithdrawApplicationInput,
} from '../../lib/schemas/application';
import type { RequestContext } from '../context/request-context';
import {
  activeStageOf,
  rejectReasonRefusal,
} from '../domain/pipeline/close-application';
import { ValidationError } from '../http/errors';
import { findOfferedRejectionReason } from '../repositories/application';
import { cancelOpenInterview } from '../repositories/interview';
import {
  applyTransition,
  type TransitionDefinition,
  type TransitionPreparation,
} from './application-transition';
import { closeApplicationLetters } from './notification/enqueue';

type CloseAction = 'REJECT' | 'WITHDRAW';
type CloseInput = {
  readonly expectedVersion: number;
  readonly comment?: string;
};
type CloseBody<I extends CloseInput> = { readonly action: CloseAction } & I;

function closeDefinition<I extends CloseInput>(
  ctx: RequestContext,
  action: CloseAction,
  input: I,
  reasonCode: string | null,
  prepare: TransitionDefinition<CloseBody<I>, TransitionPreparation>['prepare'],
): TransitionDefinition<CloseBody<I>, TransitionPreparation> {
  return {
    action,
    operation:
      action === 'REJECT' ? 'application.reject' : 'application.withdraw',
    permissions:
      action === 'REJECT'
        ? ['application.reject.recruiting', 'application.reject.hr']
        : ['application.withdraw'],
    via: null,
    body: { action, ...input },
    prepare,
    columns: ({ locked, now }) => ({
      closedFromStage: activeStageOf(locked.stage),
      closedAt: now,
      closedBy: ctx.auth.userId,
      closedReasonCode: reasonCode,
    }),
    details: () => ({
      ...(reasonCode ? { reasonCode } : {}),
      ...(input.comment ? { comment: input.comment } : {}),
    }),
    afterWrite: async (tx, _actor, { locked, now }) => {
      await cancelOpenInterview(tx, { applicationId: locked.id, now });
      await closeApplicationLetters(tx, ctx, locked.id);
    },
  };
}

export const rejectApplication = (
  ctx: RequestContext,
  applicationId: string,
  body: RejectApplicationInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(
    ctx,
    applicationId,
    rawKey,
    closeDefinition(ctx, 'REJECT', body, body.reasonCode, async (tx) => {
      const reason = await findOfferedRejectionReason(tx, body.reasonCode);
      const refused = rejectReasonRefusal(
        {
          exists: reason !== null,
          active: reason?.isActive ?? false,
          requiresComment: reason?.requiresComment ?? false,
        },
        body.comment,
      );
      if (refused) throw new ValidationError([refused]);
      return { state: {} };
    }),
  );

export const withdrawApplication = (
  ctx: RequestContext,
  applicationId: string,
  body: WithdrawApplicationInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(
    ctx,
    applicationId,
    rawKey,
    closeDefinition(ctx, 'WITHDRAW', body, null, async () => ({ state: {} })),
  );
