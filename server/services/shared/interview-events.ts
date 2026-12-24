import type { INTERVIEW_KINDS } from '../../../lib/interview-options';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { appendEvent } from '../../events';
import { closeRescheduleRequest } from '../../repositories/interview-change';
import type { LockedApplication } from '../../repositories/application-transition';
import {
  closeInterviewLetters,
  queueInterviewLetter,
  requeueSkippedLetter,
} from '../notification/enqueue';
import { addressees } from './addressees';

export type InterviewWrite =
  | {
      readonly type: 'scheduled';
      readonly kind: (typeof INTERVIEW_KINDS)[number];
      readonly interviewId: string;
      readonly scheduledAt: Date;
      readonly afterNoShow?: true;
    }
  | {
      readonly type: 'updated';
      readonly kind: (typeof INTERVIEW_KINDS)[number];
      readonly interviewId: string;
      readonly previousAt: Date;
      readonly scheduledAt: Date;
      readonly linkChanged: boolean;
      readonly durationMinutes: number | null;
    }
  | {
      readonly type: 'no_show';
      readonly interviewId: string;
      readonly who: 'CANDIDATE' | 'TL';
    };

export const subjectOf = (application: LockedApplication) =>
  ({
    subjectType: 'application',
    subjectId: application.id,
    verticalId: application.verticalId,
    vacancyId: application.vacancyId,
    candidateId: application.candidateId,
    applicationId: application.id,
  }) as const;

export async function closeRequestByOutcome(
  tx: DbExecutor,
  ctx: RequestContext,
  application: LockedApplication,
  close: {
    readonly interviewId: string;
    readonly requestId: string;
    readonly by: 'RESULT' | 'NO_SHOW';
    readonly now: Date;
  },
): Promise<void> {
  await closeRescheduleRequest(tx, {
    id: close.requestId,
    reason: close.by === 'RESULT' ? 'CLOSED' : 'NO_SHOW',
    now: close.now,
  });
  await appendEvent(tx, ctx, {
    ...subjectOf(application),
    type: 'interview.reschedule_answered',
    payload: {
      interviewId: close.interviewId,
      requestId: close.requestId,
      outcome: `CLOSED_BY_${close.by}`,
    },
  });
}

export async function recordInterviewWrite(
  tx: DbExecutor,
  ctx: RequestContext,
  application: LockedApplication,
  write: InterviewWrite,
): Promise<void> {
  const subject = subjectOf(application);
  const teamLead = () =>
    addressees(tx, {
      verticalId: application.verticalId,
      actorId: ctx.auth.userId,
      userIds: [application.teamLeadId],
    });

  if (write.type === 'no_show') {
    await appendEvent(tx, ctx, {
      ...subject,
      type: 'interview.no_show',
      payload: { interviewId: write.interviewId, who: write.who },
    });
    await closeInterviewLetters(tx, ctx, write.interviewId);
    return;
  }
  const { kind, interviewId } = write;
  if (write.type === 'scheduled') {
    await appendEvent(tx, ctx, {
      ...subject,
      type: 'interview.scheduled',
      payload:
        kind === 'SCREENING'
          ? { kind, interviewId }
          : {
              kind,
              interviewId,
              scheduledAt: write.scheduledAt.toISOString(),
              ...(write.afterNoShow ? await teamLead() : {}),
            },
    });
    ctx.lettersDue?.(await queueInterviewLetter(tx, ctx, interviewId));
    return;
  }
  const meetingMoved =
    write.linkChanged ||
    write.previousAt.getTime() !== write.scheduledAt.getTime();
  await appendEvent(tx, ctx, {
    ...subject,
    type: 'interview.updated',
    payload: {
      kind,
      interviewId,
      previousAt: write.previousAt.toISOString(),
      scheduledAt: write.scheduledAt.toISOString(),
      linkChanged: write.linkChanged,
      durationMinutes: write.durationMinutes,
      ...(kind === 'TL_INTERVIEW' && meetingMoved ? await teamLead() : {}),
    },
  });
  const queue = meetingMoved ? queueInterviewLetter : requeueSkippedLetter;
  ctx.lettersDue?.(await queue(tx, ctx, interviewId));
}
