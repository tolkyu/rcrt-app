import { and, desc, eq } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { interview } from '../db/schema';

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

export async function insertScreening(
  db: DbExecutor,
  values: {
    readonly applicationId: string;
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
      kind: 'SCREENING',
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

export async function cancelOpenScreening(
  db: DbExecutor,
  change: { readonly applicationId: string; readonly now: Date },
) {
  const [row] = await db
    .update(interview)
    .set({
      status: 'CANCELLED',
      cancelledAt: change.now,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(interview.applicationId, change.applicationId),
        eq(interview.kind, 'SCREENING'),
        eq(interview.status, 'SCHEDULED'),
      ),
    )
    .returning({ id: interview.id });
  return row?.id ?? null;
}

export async function reopenCompletedScreening(
  db: DbExecutor,
  change: { readonly applicationId: string; readonly now: Date },
) {
  const [latest] = await db
    .select({ id: interview.id })
    .from(interview)
    .where(
      and(
        eq(interview.applicationId, change.applicationId),
        eq(interview.kind, 'SCREENING'),
        eq(interview.status, 'COMPLETED'),
      ),
    )
    .orderBy(desc(interview.completedAt), desc(interview.id))
    .limit(1);
  if (!latest) return null;
  const [row] = await db
    .update(interview)
    .set({ status: 'SCHEDULED', completedAt: null, updatedAt: change.now })
    .where(and(eq(interview.id, latest.id), eq(interview.status, 'COMPLETED')))
    .returning({ id: interview.id });
  return row?.id ?? null;
}

export async function restoreCancelledScreening(
  db: DbExecutor,
  change: {
    readonly applicationId: string;
    readonly cancelledAt: Date;
    readonly now: Date;
  },
) {
  const [row] = await db
    .update(interview)
    .set({ status: 'SCHEDULED', cancelledAt: null, updatedAt: change.now })
    .where(
      and(
        eq(interview.applicationId, change.applicationId),
        eq(interview.kind, 'SCREENING'),
        eq(interview.status, 'CANCELLED'),
        eq(interview.cancelledAt, change.cancelledAt),
      ),
    )
    .returning({ id: interview.id });
  return row?.id ?? null;
}
