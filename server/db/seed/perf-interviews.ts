import { fixedClockNow } from '../../../lib/fixed-clock';
import type {
  interview,
  notificationDelivery,
  rescheduleRequest,
} from '../schema';
import { demoId } from './index';

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert'];
type Interview = Insert<typeof interview>;
type Request = Insert<typeof rescheduleRequest>;
type Delivery = Insert<typeof notificationDelivery>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REMINDERS = [
  { type: 'TL_REMINDER_24H', leadMs: DAY },
  { type: 'TL_REMINDER_1H', leadMs: HOUR },
] as const;

interface FollowUpInput {
  readonly seedIndex: number;
  readonly candidateId: string;
  readonly requestedBy: (applicationId: string) => string | null | undefined;
  readonly removed: boolean;
  readonly interviews: readonly Interview[];
}

function aroundNow(seedIndex: number): Date {
  const now = fixedClockNow().getTime();
  return new Date(
    now + ((seedIndex % 42) - 7) * DAY + (seedIndex % 9) * HOUR + HOUR,
  );
}

function rescheduleOf(
  row: Interview & { readonly id: string },
  seedIndex: number,
  requestedBy: string,
): { interview: Interview; request: Request | null } {
  const open = row.status === 'SCHEDULED';
  if ((open ? seedIndex % 3 : Math.floor(seedIndex / 10) % 10) !== 0)
    return { interview: row, request: null };
  const slots = [1, 2].map((days) => ({
    startsAt: new Date(row.scheduledAt.getTime() + days * DAY).toISOString(),
  }));
  const answered = {
    answeredBy: row.createdBy,
    answeredAt: row.updatedAt,
  };
  const state: Partial<Request> = open
    ? seedIndex % 2
      ? { status: 'PENDING_TL', counterSlots: slots, ...answered }
      : { status: 'PENDING_RECRUITER' }
    : row.status === 'COMPLETED'
      ? {
          status: 'CONFIRMED',
          confirmedSlotAt: row.scheduledAt,
          ...answered,
        }
      : { status: 'CANCELLED', closedReason: 'CLOSED' };
  return {
    interview: open ? { ...row, status: 'RESCHEDULE_PENDING' } : row,
    request: {
      ...state,
      id: demoId(`perf:reschedule:${row.id}`),
      interviewId: row.id,
      applicationId: row.applicationId,
      requestedBy,
      slots,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
  };
}

function deliveriesOf(
  row: Interview & { readonly id: string },
  input: FollowUpInput,
): Delivery[] {
  const now = fixedClockNow().getTime();
  const createdAt = row.createdAt ?? row.scheduledAt;
  const open =
    row.status === 'SCHEDULED' || row.status === 'RESCHEDULE_PENDING';
  const delivery = (type: string, state: Partial<Delivery>): Delivery => {
    const id = demoId(`perf:delivery:${row.id}:${type}`);
    return {
      id,
      type,
      recipientKind: 'CANDIDATE',
      recipientCandidateId: input.candidateId,
      entityType: 'interview',
      entityId: row.id,
      applicationId: row.applicationId,
      revision: 1,
      dedupeKey: `${type}:${row.id}:1`,
      createdAt,
      updatedAt: createdAt,
      ...state,
    };
  };
  const sent = (type: string, at: Date): Delivery =>
    delivery(type, {
      status: 'SENT',
      attempts: 1,
      sentAt: at,
      providerMessageId: `perf-${row.id}-${type}`,
    });
  const invite =
    input.seedIndex % 50 === 1
      ? delivery('TL_INVITE', {
          status: 'MANUAL_REQUIRED',
          reasonCode: 'NO_CONSENT',
        })
      : sent('TL_INVITE', createdAt);
  const reminders = REMINDERS.map(({ type, leadMs }) => {
    const due = new Date(row.scheduledAt.getTime() - leadMs);
    if (row.status === 'CANCELLED' || (open && input.removed))
      return delivery(type, { status: 'CANCELLED' });
    if (open && due.getTime() > now - HOUR)
      return delivery(type, { status: 'PENDING', nextAttemptAt: due });
    return sent(type, due);
  });
  return [invite, ...reminders];
}

export function interviewFollowUps(input: FollowUpInput): {
  interviews: Interview[];
  requests: Request[];
  deliveries: Delivery[];
} {
  const interviews: Interview[] = [];
  const requests: Request[] = [];
  const deliveries: Delivery[] = [];
  for (const source of input.interviews) {
    const { id } = source;
    if (source.kind !== 'TL_INTERVIEW' || !id) {
      interviews.push(source);
      continue;
    }
    const requestedBy = input.requestedBy(source.applicationId);
    if (!requestedBy) throw new Error('Perf interview without a Team Lead');
    const timed = {
      ...source,
      id,
      scheduledAt:
        source.status === 'SCHEDULED'
          ? aroundNow(input.seedIndex)
          : source.scheduledAt,
    };
    const moved = rescheduleOf(timed, input.seedIndex, requestedBy);
    interviews.push(moved.interview);
    if (moved.request) requests.push(moved.request);
    deliveries.push(...deliveriesOf({ ...moved.interview, id }, input));
  }
  return { interviews, requests, deliveries };
}
