import type { INTERVIEW_KINDS } from '../../lib/interview-options';
import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  ChangeScreeningInput,
  InterviewNoShowInput,
  InterviewUpdateInput,
} from '../../lib/schemas/interview';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { appendEvent } from '../events';
import { InvalidTransitionError, ValidationError } from '../http/errors';
import { insertInterview } from '../repositories/interview';
import {
  closeRescheduleRequest,
  findCurrentInterview,
  markNoShow,
  updateScheduledInterview,
  type CurrentInterview,
} from '../repositories/interview-change';
import type { LockedApplication } from '../repositories/application-transition';
import { applyTransition } from './application-transition';
import { recordInterviewWrite } from './shared/interview-events';

export const loadInterview =
  (kind: (typeof INTERVIEW_KINDS)[number]) =>
  async (tx: DbExecutor, locked: LockedApplication) => {
    const current = await findCurrentInterview(tx, locked.id, kind);
    return {
      current,
      state: {
        interview: current && {
          kind: current.kind,
          status: current.status,
          scheduledAt: current.scheduledAt,
          pending:
            current.request?.status === 'PENDING_RECRUITER' ||
            current.request?.status === 'PENDING_TL'
              ? current.request.status
              : null,
        },
      },
    };
  };

interface Change {
  readonly scheduledAt?: string;
  readonly meetUrl?: string;
  readonly durationMinutes?: number;
}

function changeOf(current: CurrentInterview, body: Change) {
  const scheduledAt = body.scheduledAt
    ? new Date(body.scheduledAt)
    : current.scheduledAt;
  const meetUrl = body.meetUrl ?? current.meetUrl;
  const durationMinutes = body.durationMinutes ?? current.durationMinutes;
  return {
    scheduledAt,
    meetUrl,
    durationMinutes,
    timeChanged: scheduledAt.getTime() !== current.scheduledAt.getTime(),
    linkChanged: meetUrl !== current.meetUrl,
    durationChanged: durationMinutes !== current.durationMinutes,
  };
}

const TIME_CHANGED = {
  action: 'application.interview_updated',
  changeKind: 'interview_changed',
} as const;
const DETAILS_CHANGED = {
  action: 'application.interview_details_updated',
  changeKind: 'interview_changed',
} as const;

const auditOf = (
  current: CurrentInterview | null,
  body: Change,
  replaced = false,
) =>
  current && (replaced || changeOf(current, body).timeChanged)
    ? TIME_CHANGED
    : DETAILS_CHANGED;

async function writeChange(
  tx: DbExecutor,
  ctx: RequestContext,
  locked: LockedApplication,
  current: CurrentInterview,
  body: Change,
  now: Date,
) {
  const change = changeOf(current, body);
  const { timeChanged, linkChanged, durationChanged } = change;
  if (!timeChanged && !linkChanged && !durationChanged && !current.request)
    throw new ValidationError([
      { path: 'body.scheduledAt', code: 'unchanged' },
    ]);
  await updateScheduledInterview(tx, {
    id: current.id,
    scheduledAt: change.scheduledAt,
    meetUrl: change.meetUrl,
    durationMinutes: change.durationMinutes,
    newRevision: timeChanged || linkChanged,
    now,
  });
  if (current.request)
    await closeRescheduleRequest(tx, {
      id: current.request.id,
      reason: 'TIME_CHANGED',
      now,
    });
  await recordInterviewWrite(tx, ctx, locked, {
    type: 'updated',
    kind: current.kind,
    interviewId: current.id,
    previousAt: current.scheduledAt,
    scheduledAt: change.scheduledAt,
    linkChanged,
    durationMinutes:
      current.kind === 'TL_INTERVIEW' ? change.durationMinutes : null,
  });
}

export const changeScreening = (
  ctx: RequestContext,
  applicationId: string,
  body: ChangeScreeningInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'CHANGE_SCREENING',
    operation: 'application.change_screening',
    permissions: ['application.interview.manage'],
    via: null,
    body,
    prepare: loadInterview('SCREENING'),
    columns: () => ({}),
    inPlaceAudit: ({ current }) => auditOf(current, body),
    afterWrite: async (tx, actor, { locked, prepared, now }) => {
      if (!prepared.current)
        throw new InvalidTransitionError('INVALID_TRANSITION');
      await writeChange(tx, actor, locked, prepared.current, body, now);
    },
  });

const isNoShow = (current: CurrentInterview) =>
  current.status === 'NO_SHOW_CANDIDATE' || current.status === 'NO_SHOW_TL';

export const updateTlInterview = (
  ctx: RequestContext,
  applicationId: string,
  body: InterviewUpdateInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: () => ({
      action: 'INTERVIEW_UPDATE',
      input: {
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
      },
    }),
    operation: 'application.interview_update',
    permissions: ['application.interview.manage'],
    via: null,
    body,
    prepare: loadInterview('TL_INTERVIEW'),
    columns: () => ({}),
    inPlaceAudit: ({ current }) =>
      auditOf(current, body, current !== null && isNoShow(current)),
    afterWrite: async (tx, actor, { locked, prepared, now }) => {
      const { current } = prepared;
      if (!current) throw new InvalidTransitionError('INVALID_TRANSITION');
      if (!isNoShow(current))
        return writeChange(tx, actor, locked, current, body, now);
      const { scheduledAt, meetUrl, durationMinutes } = changeOf(current, body);
      const interviewId = await insertInterview(tx, {
        applicationId: locked.id,
        kind: 'TL_INTERVIEW',
        scheduledAt,
        durationMinutes,
        meetUrl,
        interviewerId: locked.teamLeadId!,
        createdBy: actor.auth.userId,
        completedAt: null,
        now,
      });
      await recordInterviewWrite(tx, actor, locked, {
        type: 'scheduled',
        kind: 'TL_INTERVIEW',
        interviewId,
        scheduledAt,
        afterNoShow: true,
      });
    },
  });

export const markInterviewNoShow = (
  ctx: RequestContext,
  applicationId: string,
  body: InterviewNoShowInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'MARK_NO_SHOW',
    operation: 'application.no_show',
    permissions: ['application.interview.manage'],
    via: null,
    body,
    prepare: loadInterview('TL_INTERVIEW'),
    columns: () => ({}),
    inPlaceAudit: () => ({
      action: 'application.no_show',
      changeKind: 'interview_changed',
    }),
    afterWrite: async (tx, actor, { locked, prepared, now }) => {
      const { current } = prepared;
      if (!current) throw new InvalidTransitionError('INVALID_TRANSITION');
      await markNoShow(tx, { id: current.id, who: body.who, now });
      if (current.request) {
        await closeRescheduleRequest(tx, {
          id: current.request.id,
          reason: 'NO_SHOW',
          now,
        });
        await appendEvent(tx, actor, {
          type: 'interview.reschedule_answered',
          subjectType: 'application',
          subjectId: locked.id,
          verticalId: locked.verticalId,
          vacancyId: locked.vacancyId,
          candidateId: locked.candidateId,
          applicationId: locked.id,
          payload: {
            interviewId: current.id,
            requestId: current.request.id,
            outcome: 'CLOSED_BY_NO_SHOW',
          },
        });
      }
      await recordInterviewWrite(tx, actor, locked, {
        type: 'no_show',
        interviewId: current.id,
        who: body.who,
      });
    },
  });
