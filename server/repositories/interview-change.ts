import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import {
  PENDING_RESCHEDULE_STATUSES,
  type INTERVIEW_KINDS,
  type RESCHEDULE_CLOSED_REASONS,
} from '../../lib/interview-options';
import type { DbExecutor } from '../db';
import { interview, rescheduleRequest } from '../db/schema';

export async function findCurrentInterview(
  db: DbExecutor,
  applicationId: string,
  kind: (typeof INTERVIEW_KINDS)[number],
) {
  const [row] = await db
    .select({
      id: interview.id,
      kind: interview.kind,
      status: interview.status,
      scheduledAt: interview.scheduledAt,
      durationMinutes: interview.durationMinutes,
      meetUrl: interview.meetUrl,
    })
    .from(interview)
    .where(
      and(
        eq(interview.applicationId, applicationId),
        eq(interview.kind, kind),
        ne(interview.status, 'CANCELLED'),
      ),
    )
    .orderBy(
      sql`(${interview.status} in ('SCHEDULED', 'RESCHEDULE_PENDING')) desc`,
      desc(interview.createdAt),
      desc(interview.id),
    )
    .limit(1);
  if (!row) return null;
  const [request] = await db
    .select({ id: rescheduleRequest.id, status: rescheduleRequest.status })
    .from(rescheduleRequest)
    .where(
      and(
        eq(rescheduleRequest.interviewId, row.id),
        inArray(rescheduleRequest.status, PENDING_RESCHEDULE_STATUSES),
      ),
    )
    .limit(1);
  return { ...row, request: request ?? null };
}

export type CurrentInterview = NonNullable<
  Awaited<ReturnType<typeof findCurrentInterview>>
>;

export async function updateScheduledInterview(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly scheduledAt: Date;
    readonly meetUrl: string | null;
    readonly durationMinutes: number;
    readonly newRevision: boolean;
    readonly keepStatus?: boolean;
    readonly now: Date;
  },
) {
  await db
    .update(interview)
    .set({
      ...(change.keepStatus ? {} : { status: 'SCHEDULED' }),
      scheduledAt: change.scheduledAt,
      meetUrl: change.meetUrl,
      durationMinutes: change.durationMinutes,
      ...(change.newRevision
        ? { scheduleRevision: sql`${interview.scheduleRevision} + 1` }
        : {}),
      updatedAt: change.now,
    })
    .where(eq(interview.id, change.id));
}

export async function markNoShow(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly who: 'CANDIDATE' | 'TL';
    readonly now: Date;
  },
) {
  await db
    .update(interview)
    .set({
      status: change.who === 'CANDIDATE' ? 'NO_SHOW_CANDIDATE' : 'NO_SHOW_TL',
      updatedAt: change.now,
    })
    .where(eq(interview.id, change.id));
}

export async function closeRescheduleRequest(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly reason: (typeof RESCHEDULE_CLOSED_REASONS)[number];
    readonly now: Date;
  },
) {
  await db
    .update(rescheduleRequest)
    .set({
      status: 'CANCELLED',
      closedReason: change.reason,
      updatedAt: change.now,
    })
    .where(eq(rescheduleRequest.id, change.id));
}
