import { and, eq, or, sql } from 'drizzle-orm';
import type {
  AcceptByTeamLeadInput,
  ApplicationDto,
  DeclineByTeamLeadInput,
} from '../../lib/schemas/application';
import { application } from '../db/schema';
import { applicationWriteWhere } from '../authz/candidate-scope';
import { TL_DECISION_PERMISSIONS } from '../authz/application-tl-decision';
import { can } from '../authz/can';
import type { AuthContext } from '../authz/context';
import type { RequestContext } from '../context/request-context';
import {
  activeStageOf,
  tlDeclineReasonRefusal,
} from '../domain/pipeline/close-application';
import { isOnBehalf } from '../domain/pipeline/machine';
import { appendEvent } from '../events';
import { ValidationError } from '../http/errors';
import { findTeamLeadRejectionReason } from '../repositories/application-tl-decision';
import type { LockedApplication } from '../repositories/application-transition';
import {
  applyTransition,
  type TransitionDefinition,
  type TransitionPreparation,
  applicationRefOf,
} from './application-transition';
import { addressees } from './shared/addressees';

export const HANDOVER_WINDOW_MS = 5000;

export const tlDecisionWhere = (auth: AuthContext) =>
  or(
    and(
      eq(application.teamLeadId, auth.userId),
      applicationWriteWhere(auth, 'application.tl_decision'),
    ),
    and(
      sql`${application.teamLeadId} is distinct from ${auth.userId}`,
      applicationWriteWhere(auth, 'application.tl_decision.on_behalf'),
    ),
  )!;

export function tlDecisionGrants(auth: AuthContext, locked: LockedApplication) {
  const resource = applicationRefOf(locked);
  return new Set(
    TL_DECISION_PERMISSIONS.filter((permission) =>
      can(auth, permission, resource),
    ),
  );
}

const decision = {
  permissions: ['application.tl_decision', 'application.tl_decision.on_behalf'],
  writeWhere: tlDecisionWhere,
  grants: tlDecisionGrants,
} as const;

const onBehalfOf = (locked: LockedApplication, actorId: string) =>
  isOnBehalf({ teamLeadId: locked.teamLeadId }, actorId);

export const acceptByTeamLead = (
  ctx: RequestContext,
  applicationId: string,
  body: AcceptByTeamLeadInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    ...decision,
    action: 'TL_ACCEPT',
    operation: 'application.tl_accept',
    via: null,
    inPlaceAudit: { action: 'application.tl_accepted' },
    body,
    prepare: async () => ({ state: {} }),
    columns: ({ locked, now }) => ({
      tlDecision: 'ACCEPTED',
      tlDecidedAt: now,
      tlDecidedBy: ctx.auth.userId,
      tlDecidedFor: locked.teamLeadId,
      tlRemindOn: null,
      tlEscalateOn: null,
    }),
    details: ({ locked }) => ({
      onBehalf: onBehalfOf(locked, ctx.auth.userId),
    }),
    afterWrite: async (tx, actor, { locked }) => {
      const onBehalf = onBehalfOf(locked, actor.auth.userId);
      const recipients = await addressees(tx, {
        verticalId: locked.verticalId,
        actorId: actor.auth.userId,
        userIds: [locked.ownerId, onBehalf ? locked.teamLeadId : null],
      });
      await appendEvent(tx, actor, {
        type: 'application.tl_accepted',
        subjectType: 'application',
        subjectId: locked.id,
        verticalId: locked.verticalId,
        vacancyId: locked.vacancyId,
        candidateId: locked.candidateId,
        applicationId: locked.id,
        payload: { onBehalf, ...recipients },
      });
    },
  });

export const teamLeadRejectionColumns = (
  locked: Pick<LockedApplication, 'stage'>,
  rejection: {
    readonly reasonCode: string;
    readonly actorId: string;
    readonly now: Date;
  },
) => ({
  closedFromStage: activeStageOf(locked.stage),
  closedAt: rejection.now,
  closedBy: rejection.actorId,
  closedReasonCode: rejection.reasonCode,
  tlRejectedAt: rejection.now,
  handoverDueAt: new Date(rejection.now.getTime() + HANDOVER_WINDOW_MS),
});

export const declineByTeamLead = (
  ctx: RequestContext,
  applicationId: string,
  body: DeclineByTeamLeadInput,
  rawKey: string,
): Promise<ApplicationDto> => {
  const definition: TransitionDefinition<
    DeclineByTeamLeadInput,
    TransitionPreparation
  > = {
    ...decision,
    action: 'TL_DECLINE',
    operation: 'application.tl_decline',
    via: 'TL_DECLINE',
    body,
    prepare: async (tx) => {
      const reason = await findTeamLeadRejectionReason(tx, body.reasonCode);
      const refused = tlDeclineReasonRefusal(
        body.reasonCode,
        {
          exists: reason !== null,
          active: reason?.isActive ?? false,
          requiresComment: reason?.requiresComment ?? false,
        },
        body.comment,
      );
      if (refused) throw new ValidationError([refused]);
      return { state: {} };
    },
    columns: ({ locked, now }) => ({
      ...teamLeadRejectionColumns(locked, {
        reasonCode: body.reasonCode,
        actorId: ctx.auth.userId,
        now,
      }),
      tlDecidedAt: now,
      tlDecidedBy: ctx.auth.userId,
      tlDecidedFor: locked.teamLeadId,
    }),
    details: ({ locked }) => ({
      reasonCode: body.reasonCode,
      teamLeadId: locked.teamLeadId,
      onBehalf: onBehalfOf(locked, ctx.auth.userId),
      ...(body.comment ? { comment: body.comment } : {}),
    }),
  };
  return applyTransition(ctx, applicationId, rawKey, definition);
};
