import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  PENDING_RESCHEDULE_STATUSES,
  type INTERVIEW_KINDS,
  type INTERVIEW_RESULTS,
} from '../../lib/interview-options';
import type { DbExecutor } from '../db';
import { interview, rescheduleRequest } from '../db/schema';

export async function findScheduledScreening(
  db: DbExecutor,
  applicationId: string,
) {
  const [row] = await db
    .select({ id: interview.id, meetUrl: interview.meetUrl })
    .from(interview)
    .where(
      and(
        eq(interview.applicationId, applicationId),
        eq(interview.kind, 'SCREENING'),
        eq(interview.status, 'SCHEDULED'),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertInterview(
  db: DbExecutor,
  values: {
    readonly applicationId: string;
    readonly kind: (typeof INTERVIEW_KINDS)[number];
    readonly durationMinutes?: number;
    readonly scheduledAt: Date;
    readonly meetUrl: string | null;
    readonly interviewerId: string;
    readonly createdBy: string;
    readonly completedAt: Date | null;
    readonly now: Date;
  },
) {
  const [row] = await db
    .insert(interview)
    .values({
      applicationId: values.applicationId,
      kind: values.kind,
      durationMinutes: values.durationMinutes,
      status: values.completedAt ? 'COMPLETED' : 'SCHEDULED',
      meetUrl: values.meetUrl,
      scheduledAt: values.scheduledAt,
      interviewerId: values.interviewerId,
      createdBy: values.createdBy,
      completedAt: values.completedAt,
      createdAt: values.now,
      updatedAt: values.now,
    })
    .returning({ id: interview.id });
  return row!.id;
}

export async function completeScreening(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly meetUrl: string;
    readonly now: Date;
  },
) {
  const [row] = await db
    .update(interview)
    .set({
      status: 'COMPLETED',
      meetUrl: change.meetUrl,
      completedAt: change.now,
      updatedAt: change.now,
    })
    .where(and(eq(interview.id, change.id), eq(interview.status, 'SCHEDULED')))
    .returning({ id: interview.id });
  return row?.id ?? null;
}

export async function cancelOpenInterview(
  db: DbExecutor,
  change: { readonly applicationId: string; readonly now: Date },
) {
  await db
    .update(rescheduleRequest)
    .set({ status: 'CANCELLED', closedReason: 'CLOSED', updatedAt: change.now })
    .where(
      and(
        eq(rescheduleRequest.applicationId, change.applicationId),
        inArray(rescheduleRequest.status, PENDING_RESCHEDULE_STATUSES),
      ),
    );
  await db
    .update(interview)
    .set({
      status: 'CANCELLED',
      cancelledAt: change.now,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(interview.applicationId, change.applicationId),
        inArray(interview.status, ['SCHEDULED', 'RESCHEDULE_PENDING']),
      ),
    );
}

const nextRevision = sql`${interview.scheduleRevision} + 1`;

export async function reopenCompletedInterview(
  db: DbExecutor,
  change: {
    readonly applicationId: string;
    readonly kind: (typeof INTERVIEW_KINDS)[number];
    readonly completedAt?: Date;
    readonly interviewerId?: string | null;
    readonly now: Date;
  },
) {
  const [latest] = await db
    .select({ id: interview.id })
    .from(interview)
    .where(
      and(
        eq(interview.applicationId, change.applicationId),
        eq(interview.kind, change.kind),
        eq(interview.status, 'COMPLETED'),
        change.completedAt
          ? eq(interview.completedAt, change.completedAt)
          : undefined,
      ),
    )
    .orderBy(desc(interview.completedAt), desc(interview.id))
    .limit(1);
  if (!latest) return;
  await db
    .update(interview)
    .set({
      status: 'SCHEDULED',
      completedAt: null,
      result: null,
      resultRecordedBy: null,
      resultRecordedFor: null,
      ...(change.interviewerId && change.kind === 'TL_INTERVIEW'
        ? { interviewerId: change.interviewerId }
        : {}),
      scheduleRevision: nextRevision,
      updatedAt: change.now,
    })
    .where(and(eq(interview.id, latest.id), eq(interview.status, 'COMPLETED')));
}

export async function restoreCancelledInterview(
  db: DbExecutor,
  change: {
    readonly applicationId: string;
    readonly cancelledAt: Date;
    readonly interviewerId?: string | null;
    readonly now: Date;
  },
) {
  await db
    .update(interview)
    .set({
      status: 'SCHEDULED',
      cancelledAt: null,
      ...(change.interviewerId
        ? {
            interviewerId: sql`case when ${interview.kind} = 'TL_INTERVIEW' then ${change.interviewerId}::uuid else ${interview.interviewerId} end`,
          }
        : {}),
      scheduleRevision: nextRevision,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(interview.applicationId, change.applicationId),
        eq(interview.status, 'CANCELLED'),
        eq(interview.cancelledAt, change.cancelledAt),
      ),
    );
}

export async function findOpenTlInterview(
  db: DbExecutor,
  applicationId: string,
) {
  const [row] = await db
    .select({
      id: interview.id,
      status: interview.status,
      scheduledAt: interview.scheduledAt,
      requestId: rescheduleRequest.id,
      requestStatus: rescheduleRequest.status,
    })
    .from(interview)
    .leftJoin(
      rescheduleRequest,
      and(
        eq(rescheduleRequest.interviewId, interview.id),
        inArray(rescheduleRequest.status, PENDING_RESCHEDULE_STATUSES),
      ),
    )
    .where(
      and(
        eq(interview.applicationId, applicationId),
        eq(interview.kind, 'TL_INTERVIEW'),
        inArray(interview.status, ['SCHEDULED', 'RESCHEDULE_PENDING']),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function completeTlInterview(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly result: (typeof INTERVIEW_RESULTS)[number];
    readonly recordedBy: string;
    readonly recordedFor: string | null;
    readonly now: Date;
  },
) {
  await db
    .update(interview)
    .set({
      status: 'COMPLETED',
      result: change.result,
      resultRecordedBy: change.recordedBy,
      resultRecordedFor: change.recordedFor,
      completedAt: change.now,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(interview.id, change.id),
        inArray(interview.status, ['SCHEDULED', 'RESCHEDULE_PENDING']),
      ),
    );
}

export async function closeRescheduleRequest(
  db: DbExecutor,
  change: { readonly id: string; readonly now: Date },
) {
  await db
    .update(rescheduleRequest)
    .set({ status: 'CANCELLED', closedReason: 'CLOSED', updatedAt: change.now })
    .where(
      and(
        eq(rescheduleRequest.id, change.id),
        inArray(rescheduleRequest.status, PENDING_RESCHEDULE_STATUSES),
      ),
    );
}
