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
import { hasTeamLead } from '../domain/pipeline/machine';
import type { PipelinePermission } from '../domain/pipeline/transitions';
import { addWorkingDays } from '../domain/pipeline/working-days';
import { appendEvent } from '../events';
import { findActiveInGroup } from '../repositories/application';
import { isSystemRejectionReason } from '../repositories/application-undo';
import {
  reopenCompletedInterview,
  restoreCancelledInterview,
} from '../repositories/interview';
import { findLatestAttemptHr } from '../repositories/polygraph';
import { tlDecisionGrants, tlDecisionWhere } from './application-tl-decision';
import { applicationRefOf, applyTransition } from './application-transition';
import { handedOverAddressees } from './shared/addressees';
import { reenterAttempt } from './shared/polygraph-attempts';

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
      'application.interview.reject',
      'application.reject.undo',
    ],
    via: 'UNDO_REJECT',
    writeWhere: (auth) =>
      or(
        tlDecisionWhere(auth),
        applicationWriteWhere(auth, 'application.interview.reject'),
        applicationWriteWhere(auth, 'application.reject.undo'),
      )!,
    grants: (auth, locked) => {
      const resource = applicationRefOf(locked);
      const atInterview = locked.closedFromStage === 'TL_INTERVIEW';
      const held = new Set<PipelinePermission>(
        atInterview ? [] : tlDecisionGrants(auth, locked),
      );
      if (atInterview && can(auth, 'application.interview.reject', resource))
        held.add('application.interview.reject');
      if (can(auth, 'application.reject.undo', resource))
        held.add('application.reject.undo');
      return held;
    },
    canUndoClose: (grants) =>
      [...grants].some((code) => code !== 'application.reject.undo'),
    body,
    parties: async (tx, id) => [await findLatestAttemptHr(tx, id)],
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
      const toTeamLead = hasTeamLead(to);
      return {
        closedFromStage: null,
        closedAt: null,
        closedBy: null,
        closedReasonCode: null,
        tlRejectedAt: null,
        handoverDueAt: null,
        handoverAt: null,
        handoverOffer: null,
        ...(declined && locked.closedFromStage === 'SUBMITTED_TO_TL'
          ? { tlDecidedAt: null, tlDecidedBy: null, tlDecidedFor: null }
          : {}),
        ...(toTeamLead ? { teamLeadId: vacancy.teamLeadId } : {}),
        ...(to === 'SUBMITTED_TO_TL' && locked.tlDecision === 'PENDING'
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
    afterWrite: async (tx, actor, step) => {
      const { locked, vacancy, to, now } = step;
      if (to === 'POLYGRAPH' && locked.closedAt)
        await reenterAttempt(tx, actor, step, {
          type: 'undoReject',
          closedAt: locked.closedAt,
        });
      if (locked.closedAt) {
        const change = {
          applicationId: locked.id,
          interviewerId: hasTeamLead(to) ? vacancy.teamLeadId : null,
          now,
        };
        await restoreCancelledInterview(tx, {
          ...change,
          cancelledAt: locked.closedAt,
        });
        if (locked.closedFromStage === 'TL_INTERVIEW' && locked.tlRejectedAt)
          await reopenCompletedInterview(tx, {
            ...change,
            kind: 'TL_INTERVIEW',
            completedAt: locked.closedAt,
          });
      }
      if (locked.handoverAt)
        await appendEvent(tx, actor, {
          type: 'application.handover_revoked',
          subjectType: 'application',
          subjectId: locked.id,
          verticalId: locked.verticalId,
          vacancyId: locked.vacancyId,
          candidateId: locked.candidateId,
          applicationId: locked.id,
          payload: await handedOverAddressees(tx, locked.id, actor.auth.userId),
        });
    },
  });
