import { or } from 'drizzle-orm';
import {
  TL_ESCALATE_WORKING_DAYS,
  TL_REMIND_WORKING_DAYS,
} from '../../lib/interview-options';
import { kyivDate } from '../../lib/kyiv-date';
import type {
  ApplicationDto,
  UndoApplicationCloseInput,
} from '../../lib/schemas/application';
import { applicationWriteWhere } from '../authz/candidate-scope';
import { can } from '../authz/can';
import type { RequestContext } from '../context/request-context';
import { activeStageOf } from '../domain/pipeline/close-application';
import type { PipelinePermission } from '../domain/pipeline/transitions';
import { addWorkingDays } from '../domain/pipeline/working-days';
import { appendEvent } from '../events';
import { findActiveInGroup } from '../repositories/application';
import { isSystemRejectionReason } from '../repositories/application-undo';
import { restoreCancelledScreening } from '../repositories/interview';
import {
  applicationRefOf,
  tlDecisionGrants,
  tlDecisionWhere,
} from './application-tl-decision';
import { applyTransition } from './application-transition';
import { handedOverAddressees } from './shared/addressees';

export const undoApplicationClose = (
  ctx: RequestContext,
  applicationId: string,
  body: UndoApplicationCloseInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'UNDO_REJECT',
    operation: 'application.undo_close',
    permissions: [
      'application.tl_decision',
      'application.tl_decision.on_behalf',
      'application.reject.undo',
    ],
    via: 'UNDO_REJECT',
    writeWhere: (auth) =>
      or(
        tlDecisionWhere(auth),
        applicationWriteWhere(auth, 'application.reject.undo'),
      )!,
    grants: (auth, locked) => {
      const held = new Set<PipelinePermission>(tlDecisionGrants(auth, locked));
      if (can(auth, 'application.reject.undo', applicationRefOf(locked)))
        held.add('application.reject.undo');
      return held;
    },
    canUndoClose: (grants) =>
      grants.has('application.tl_decision') ||
      grants.has('application.tl_decision.on_behalf'),
    body,
    prepare: async (tx, locked) => {
      if (
        locked.stage !== 'REJECTED' ||
        locked.closedAt === null ||
        locked.closedBy === null
      )
        return { state: { undo: null } };
      const [systemRejection, inGroup] = await Promise.all([
        isSystemRejectionReason(tx, locked.closedReasonCode),
        locked.positionId
          ? findActiveInGroup(tx, locked.candidateId, locked.positionId)
          : Promise.resolve(null),
      ]);
      return {
        state: {
          undo: {
            closedAt: locked.closedAt,
            closedBy: locked.closedBy,
            closedFromStage: locked.closedFromStage
              ? activeStageOf(locked.closedFromStage)
              : null,
            handoverDueAt: locked.handoverDueAt,
            handoverAt: locked.handoverAt,
            routed: locked.routed,
          },
          systemRejection,
          activeInGroup: inGroup !== null,
        },
      };
    },
    columns: ({ locked, vacancy, to, now }) => {
      const today = kyivDate(now);
      const declined = locked.tlRejectedAt !== null;
      const toTeamLead = to === 'SUBMITTED_TO_TL';
      return {
        closedFromStage: null,
        closedAt: null,
        closedBy: null,
        closedReasonCode: null,
        tlRejectedAt: null,
        handoverDueAt: null,
        handoverAt: null,
        ...(declined ? { tlDecidedAt: null, tlDecidedBy: null } : {}),
        ...(toTeamLead ? { teamLeadId: vacancy.teamLeadId } : {}),
        ...(toTeamLead && locked.tlDecision === 'PENDING'
          ? {
              tlRemindOn: addWorkingDays(today, TL_REMIND_WORKING_DAYS),
              tlEscalateOn: addWorkingDays(today, TL_ESCALATE_WORKING_DAYS),
            }
          : {}),
      };
    },
    details: ({ undo }) => ({
      ...(undo ? { window: undo.window } : {}),
      ...(body.comment ? { comment: body.comment } : {}),
    }),
    afterWrite: async (tx, actor, { locked, now }) => {
      if (locked.closedAt)
        await restoreCancelledScreening(tx, {
          applicationId: locked.id,
          cancelledAt: locked.closedAt,
          now,
        });
      if (locked.handoverAt)
        await appendEvent(tx, actor, {
          type: 'application.handover_revoked',
          subjectType: 'application',
          subjectId: locked.id,
          verticalId: locked.verticalId,
          vacancyId: locked.vacancyId,
          candidateId: locked.candidateId,
          applicationId: locked.id,
          payload: await handedOverAddressees(tx, locked.id),
        });
    },
  });
