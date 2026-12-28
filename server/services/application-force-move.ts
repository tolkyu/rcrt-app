import type {
  ApplicationDto,
  ForceMoveApplicationInput,
} from '../../lib/schemas/application';
import type { RequestContext } from '../context/request-context';
import {
  forceMoveRefusal,
  forceTeamLeadId,
} from '../domain/pipeline/force-move';
import { ConflictError } from '../http/errors';
import {
  cancelOpenInterview,
  insertInterview,
} from '../repositories/interview';
import {
  insertUnassignedAttempt,
  isPolygraphProven,
} from '../repositories/polygraph';
import { applyTransition } from './application-transition';
import { recordInterviewWrite } from './shared/interview-events';
import { tlSubmissionColumns } from './shared/tl-submission';

export const forceMoveApplication = (
  ctx: RequestContext,
  applicationId: string,
  body: ForceMoveApplicationInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    event: 'application.force_moved',
    operation: 'application.force_move',
    permissions: ['application.force_move'],
    via: null,
    body,
    prepare: async (tx, locked) => ({
      polygraphProven:
        body.targetStage === 'OFFER' &&
        (await isPolygraphProven(tx, locked.id)),
      state: {},
    }),
    judge: ({ locked, vacancy, prepared, now }) => {
      const code = forceMoveRefusal(
        {
          stage: locked.stage,
          vacancyStatus: vacancy.status,
          vacancyDeleted: vacancy.deleted,
          hasTeamLead:
            forceTeamLeadId(locked.stage, {
              application: locked.teamLeadId,
              vacancy: vacancy.teamLeadId,
            }) !== null,
          polygraphProven: prepared.polygraphProven,
        },
        body.targetStage,
      );
      if (code) return { ok: false, code };
      if (
        body.targetStage === 'TL_INTERVIEW' &&
        Date.parse(body.scheduledAt) <= now.getTime()
      )
        return { ok: false, code: 'TIME_IN_PAST' };
      return { ok: true, to: body.targetStage, undo: null };
    },
    columns: ({ locked, vacancy, to, now }) => {
      const entry =
        locked.stage === 'NEW' || locked.stage === 'IN_WORK'
          ? { teamLeadId: vacancy.teamLeadId, submittedAt: now }
          : {};
      return to === 'SUBMITTED_TO_TL'
        ? tlSubmissionColumns(vacancy.teamLeadId, now)
        : { ...entry, tlDecision: 'ACCEPTED' };
    },
    details: () => ({ comment: body.comment }),
    afterWrite: async (tx, actor, { locked, vacancy, now }) => {
      await cancelOpenInterview(tx, { applicationId: locked.id, now });
      if (body.targetStage === 'POLYGRAPH')
        await insertUnassignedAttempt(tx, locked.id, now);
      if (body.targetStage !== 'TL_INTERVIEW') return;
      const interviewerId = forceTeamLeadId(locked.stage, {
        application: locked.teamLeadId,
        vacancy: vacancy.teamLeadId,
      });
      if (!interviewerId) throw new ConflictError('VACANCY_HAS_NO_TEAM_LEAD');
      const scheduledAt = new Date(body.scheduledAt);
      const interviewId = await insertInterview(tx, {
        applicationId: locked.id,
        kind: 'TL_INTERVIEW',
        scheduledAt,
        durationMinutes: body.durationMinutes,
        meetUrl: body.meetUrl,
        interviewerId,
        createdBy: actor.auth.userId,
        completedAt: null,
        now,
      });
      await recordInterviewWrite(tx, actor, locked, {
        type: 'scheduled',
        kind: 'TL_INTERVIEW',
        interviewId,
        scheduledAt,
      });
    },
  });
