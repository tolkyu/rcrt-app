import type {
  ApplicationDto,
  StartScreeningInput,
  SubmitToTeamLeadInput,
} from '../../lib/schemas/application';
import type { RequestContext } from '../context/request-context';
import { appendEvent } from '../events';
import { ConflictError } from '../http/errors';
import {
  completeScreening,
  findScheduledScreening,
  insertInterview,
} from '../repositories/interview';
import { applyTransition } from './application-transition';
import { recordInterviewWrite } from './shared/interview-events';
import { tlSubmissionColumns } from './shared/tl-submission';

export const startScreening = (
  ctx: RequestContext,
  applicationId: string,
  body: StartScreeningInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'START_SCREENING',
    operation: 'application.start_screening',
    permissions: ['application.move.in_work'],
    via: 'START_SCREENING',
    body,
    prepare: async () => ({ state: {} }),
    columns: () => ({}),
    afterWrite: async (tx, actor, { locked, now }) => {
      const interviewId = await insertInterview(tx, {
        kind: 'SCREENING',
        applicationId: locked.id,
        scheduledAt: new Date(body.scheduledAt),
        meetUrl: body.meetUrl ?? null,
        interviewerId: locked.ownerId,
        createdBy: actor.auth.userId,
        completedAt: null,
        now,
      });
      await recordInterviewWrite(tx, actor, locked, {
        type: 'scheduled',
        kind: 'SCREENING',
        interviewId,
        scheduledAt: new Date(body.scheduledAt),
      });
    },
  });

export const submitToTeamLead = (
  ctx: RequestContext,
  applicationId: string,
  body: SubmitToTeamLeadInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'SUBMIT_TO_TL',
    operation: 'application.submit_to_tl',
    permissions: ['application.move.submitted_to_tl'],
    via: 'SUBMIT_TO_TL',
    body,
    prepare: async (tx, locked) => {
      const screening = await findScheduledScreening(tx, locked.id);
      const meetUrl = body.meetUrl ?? screening?.meetUrl ?? null;
      return { screening, meetUrl, state: { meetUrl } };
    },
    columns: ({ vacancy, now }) => tlSubmissionColumns(vacancy.teamLeadId, now),
    afterWrite: async (tx, actor, { locked, prepared, now }) => {
      const meetUrl = prepared.meetUrl;
      if (!meetUrl) throw new ConflictError('MEET_LINK_REQUIRED');
      const interviewId = prepared.screening
        ? await completeScreening(tx, {
            id: prepared.screening.id,
            meetUrl,
            now,
          })
        : await insertInterview(tx, {
            kind: 'SCREENING',
            applicationId: locked.id,
            scheduledAt: now,
            meetUrl,
            interviewerId: locked.ownerId,
            createdBy: actor.auth.userId,
            completedAt: now,
            now,
          });
      if (!interviewId) throw new ConflictError('STALE_STATE');
      await appendEvent(tx, actor, {
        type: 'interview.completed',
        subjectType: 'application',
        subjectId: locked.id,
        verticalId: locked.verticalId,
        vacancyId: locked.vacancyId,
        candidateId: locked.candidateId,
        applicationId: locked.id,
        payload: { kind: 'SCREENING', interviewId },
        pii: {
          screeningNotes: body.screeningNotes,
          tlSummary: body.tlSummary,
        },
      });
    },
  });
