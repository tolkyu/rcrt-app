import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  InterviewPassInput,
  InterviewRejectInput,
} from '../../lib/schemas/interview';
import type { INTERVIEW_RESULTS } from '../../lib/interview-options';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { isOnBehalf } from '../domain/pipeline/machine';
import { appendEvent } from '../events';
import { ValidationError } from '../http/errors';
import { listOfferedRejectionReasons } from '../repositories/application';
import type { LockedApplication } from '../repositories/application-transition';
import {
  closeRescheduleRequest,
  completeTlInterview,
  findOpenTlInterview,
} from '../repositories/interview';
import { applyTransition } from './application-transition';
import { HANDOVER_WINDOW_MS } from './application-tl-decision';

async function prepareResult(tx: DbExecutor, locked: LockedApplication) {
  const open = await findOpenTlInterview(tx, locked.id);
  return {
    state: {
      interview: open && {
        kind: 'TL_INTERVIEW' as const,
        status: open.status,
        scheduledAt: open.scheduledAt,
        pending:
          open.requestStatus === 'PENDING_RECRUITER' ||
          open.requestStatus === 'PENDING_TL'
            ? open.requestStatus
            : null,
      },
    },
    open,
  };
}

type Prepared = Awaited<ReturnType<typeof prepareResult>>;

async function recordResult(
  tx: DbExecutor,
  ctx: RequestContext,
  step: {
    readonly locked: LockedApplication;
    readonly prepared: Prepared;
    readonly now: Date;
  },
  result: (typeof INTERVIEW_RESULTS)[number],
  feedback: string,
) {
  const { locked, now } = step;
  const open = step.prepared.open!;
  const event = {
    subjectType: 'application',
    subjectId: locked.id,
    verticalId: locked.verticalId,
    vacancyId: locked.vacancyId,
    candidateId: locked.candidateId,
    applicationId: locked.id,
  } as const;
  await completeTlInterview(tx, {
    id: open.id,
    result,
    recordedBy: ctx.auth.userId,
    recordedFor: locked.teamLeadId,
    now,
  });
  if (open.requestId) {
    await closeRescheduleRequest(tx, { id: open.requestId, now });
    await appendEvent(tx, ctx, {
      ...event,
      type: 'interview.reschedule_answered',
      payload: {
        interviewId: open.id,
        requestId: open.requestId,
        outcome: 'CLOSED_BY_RESULT',
      },
    });
  }
  await appendEvent(tx, ctx, {
    ...event,
    type: 'interview.result_recorded',
    payload: {
      interviewId: open.id,
      result,
      onBehalf: isOnBehalf(locked, ctx.auth.userId),
    },
    pii: { feedback },
  });
}

export const passTlInterview = (
  ctx: RequestContext,
  applicationId: string,
  body: InterviewPassInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'TL_INTERVIEW_PASS',
    operation: 'application.tl_interview_pass',
    permissions: ['application.move.polygraph'],
    via: 'TL_INTERVIEW_PASS',
    body,
    prepare: prepareResult,
    columns: () => ({}),
    details: ({ locked }) => ({
      onBehalf: isOnBehalf(locked, ctx.auth.userId),
    }),
    afterWrite: (tx, actor, step) =>
      recordResult(tx, actor, step, 'PASS', body.feedback),
  });

export const rejectTlInterview = (
  ctx: RequestContext,
  applicationId: string,
  body: InterviewRejectInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'TL_INTERVIEW_REJECT',
    operation: 'application.tl_interview_reject',
    permissions: ['application.interview.reject'],
    via: 'TL_INTERVIEW_REJECT',
    body,
    prepare: async (tx, locked) => {
      const offered = await listOfferedRejectionReasons(tx, 'TL_INTERVIEW');
      if (!offered.some((reason) => reason.code === body.reasonCode))
        throw new ValidationError([
          { path: 'body.reasonCode', code: 'unknown_reason' },
        ]);
      return prepareResult(tx, locked);
    },
    columns: ({ now }) => ({
      closedFromStage: 'TL_INTERVIEW',
      closedAt: now,
      closedBy: ctx.auth.userId,
      closedReasonCode: body.reasonCode,
      tlRejectedAt: now,
      handoverDueAt: new Date(now.getTime() + HANDOVER_WINDOW_MS),
    }),
    details: ({ locked }) => ({
      reasonCode: body.reasonCode,
      teamLeadId: locked.teamLeadId,
      onBehalf: isOnBehalf(locked, ctx.auth.userId),
      comment: body.feedback,
    }),
    afterWrite: (tx, actor, step) =>
      recordResult(tx, actor, step, 'REJECT', body.feedback),
  });
