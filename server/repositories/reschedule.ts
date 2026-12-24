import { count, eq } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { interview, rescheduleRequest } from '../db/schema';

export interface OfferedSlot {
  readonly startsAt: string;
}

export async function insertRescheduleRequest(
  db: DbExecutor,
  values: {
    readonly interviewId: string;
    readonly applicationId: string;
    readonly requestedBy: string;
    readonly slots: readonly OfferedSlot[];
    readonly now: Date;
  },
) {
  const [row] = await db
    .insert(rescheduleRequest)
    .values({
      interviewId: values.interviewId,
      applicationId: values.applicationId,
      requestedBy: values.requestedBy,
      slots: values.slots,
      createdAt: values.now,
      updatedAt: values.now,
    })
    .returning({ id: rescheduleRequest.id });
  return row!.id;
}

export async function markInterviewReschedulePending(
  db: DbExecutor,
  change: { readonly id: string; readonly now: Date },
) {
  await db
    .update(interview)
    .set({ status: 'RESCHEDULE_PENDING', updatedAt: change.now })
    .where(eq(interview.id, change.id));
}

export async function findOfferedSlots(db: DbExecutor, requestId: string) {
  const [row] = await db
    .select({
      slots: rescheduleRequest.slots,
      counterSlots: rescheduleRequest.counterSlots,
    })
    .from(rescheduleRequest)
    .where(eq(rescheduleRequest.id, requestId))
    .limit(1);
  return row!;
}

export async function counterRescheduleRequest(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly counterSlots: readonly OfferedSlot[];
    readonly answeredBy: string;
    readonly now: Date;
  },
) {
  await db
    .update(rescheduleRequest)
    .set({
      status: 'PENDING_TL',
      counterSlots: change.counterSlots,
      answeredBy: change.answeredBy,
      answeredAt: change.now,
      updatedAt: change.now,
    })
    .where(eq(rescheduleRequest.id, change.id));
}

export async function confirmRescheduleRequest(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly slotAt: Date;
    readonly answeredBy: string;
    readonly now: Date;
  },
) {
  await db
    .update(rescheduleRequest)
    .set({
      status: 'CONFIRMED',
      confirmedSlotAt: change.slotAt,
      answeredBy: change.answeredBy,
      answeredAt: change.now,
      updatedAt: change.now,
    })
    .where(eq(rescheduleRequest.id, change.id));
}

export async function countRescheduleRequests(
  db: DbExecutor,
  applicationId: string,
) {
  const [row] = await db
    .select({ total: count() })
    .from(rescheduleRequest)
    .where(eq(rescheduleRequest.applicationId, applicationId));
  return row!.total;
}
