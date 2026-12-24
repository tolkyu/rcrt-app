import type { ApplicationDto } from '../../lib/schemas/application';
import type { ScheduleTlInterviewInput } from '../../lib/schemas/interview';
import type { RequestContext } from '../context/request-context';
import { appendEvent } from '../events';
import { ConflictError } from '../http/errors';
import { insertInterview } from '../repositories/interview';
import { applyTransition } from './application-transition';

export const scheduleTlInterview = (
  ctx: RequestContext,
  applicationId: string,
  body: ScheduleTlInterviewInput,
  rawKey: string,
): Promise<ApplicationDto> => {
  const scheduledAt = new Date(body.scheduledAt);
  return applyTransition(ctx, applicationId, rawKey, {
    action: () => ({
      action: 'SCHEDULE_TL_INTERVIEW',
      input: { scheduledAt },
    }),
    operation: 'application.schedule_tl_interview',
    permissions: ['application.move.tl_interview'],
    via: 'SCHEDULE_TL_INTERVIEW',
    body,
    prepare: async () => ({ state: {} }),
    columns: () => ({}),
    afterWrite: async (tx, actor, { locked, now }) => {
      if (!body.meetUrl) throw new ConflictError('MEET_LINK_REQUIRED');
      const interviewId = await insertInterview(tx, {
        applicationId: locked.id,
        kind: 'TL_INTERVIEW',
        scheduledAt,
        durationMinutes: body.durationMinutes,
        meetUrl: body.meetUrl,
        interviewerId: locked.teamLeadId!,
        createdBy: actor.auth.userId,
        completedAt: null,
        now,
      });
      await appendEvent(tx, actor, {
        type: 'interview.scheduled',
        subjectType: 'application',
        subjectId: locked.id,
        verticalId: locked.verticalId,
        vacancyId: locked.vacancyId,
        candidateId: locked.candidateId,
        applicationId: locked.id,
        payload: {
          kind: 'TL_INTERVIEW',
          interviewId,
          scheduledAt: scheduledAt.toISOString(),
        },
      });
    },
  });
};
