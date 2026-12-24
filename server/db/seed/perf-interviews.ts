import { fixedClockNow } from '../../../lib/fixed-clock';
import type { interview, rescheduleRequest } from '../schema';
import { demoId } from './index';

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert'];
type Interview = Insert<typeof interview>;
type Request = Insert<typeof rescheduleRequest>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
interface FollowUpInput {
  readonly seedIndex: number;
  readonly requestedBy: (applicationId: string) => string | null | undefined;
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

export function interviewFollowUps(input: FollowUpInput): {
  interviews: Interview[];
  requests: Request[];
} {
  const interviews: Interview[] = [];
  const requests: Request[] = [];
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
  }
  return { interviews, requests };
}
