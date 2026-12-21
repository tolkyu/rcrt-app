import { createHash } from 'node:crypto';
import { ACTIVE_APPLICATION_STAGES } from '../../../lib/candidate-options';
import {
  CLOSED_APPLICATION_STAGES,
  HANDOVER_WINDOW_SECONDS,
  TL_ESCALATE_WORKING_DAYS,
  TL_REMIND_WORKING_DAYS,
} from '../../../lib/interview-options';
import type { application, interview } from '../schema';

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert'];
type StageStep = {
  readonly stage: Insert<typeof application>['stage'];
  readonly at: Date;
};
type ApplicationColumns = Pick<
  Insert<typeof application>,
  | 'tlDecidedBy'
  | 'tlRejectedAt'
  | 'tlRemindOn'
  | 'tlEscalateOn'
  | 'closedFromStage'
  | 'handoverDueAt'
  | 'handoverAt'
>;

export interface PipelineSeedInput {
  readonly applicationId: string;
  readonly interviewId: string;
  readonly ownerId: string;
  readonly teamLeadId: string | null;
  readonly end: StageStep['stage'];
  readonly reasonCode: string | null;
  readonly decided: boolean;
  readonly closedAt: Date | null;
  readonly path: readonly StageStep[];
  readonly routedIn: boolean;
}

const KYIV_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
});
type ActiveStage = (typeof ACTIVE_APPLICATION_STAGES)[number];
const isActiveStage = (stage: string): stage is ActiveStage =>
  ACTIVE_APPLICATION_STAGES.some((active) => active === stage);
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function addWorkingDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  for (let left = days; left > 0;) {
    day.setUTCDate(day.getUTCDate() + 1);
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return day.toISOString().slice(0, 10);
}

function meetUrl(applicationId: string): string {
  const bytes = createHash('sha256').update(applicationId).digest();
  const letters = (from: number, length: number) =>
    Array.from(
      { length },
      (_, i) => LETTERS[(bytes[from + i] ?? 0) % LETTERS.length],
    ).join('');
  return `https://meet.google.com/${letters(0, 3)}-${letters(3, 4)}-${letters(7, 3)}`;
}

export function pipelineSeed(input: PipelineSeedInput): {
  application: ApplicationColumns;
  interview: Insert<typeof interview> | null;
} {
  const { path, end, closedAt, applicationId, ownerId } = input;
  const archived = CLOSED_APPLICATION_STAGES.some((closed) => closed === end);
  const previous = archived ? path[path.length - 2]?.stage : undefined;
  const closedFromStage = previous && isActiveStage(previous) ? previous : null;
  const declined =
    end === 'REJECTED' &&
    input.reasonCode === 'TL_DECLINED_PROFILE' &&
    previous === 'SUBMITTED_TO_TL';
  const interviewRejected =
    end === 'REJECTED' &&
    input.reasonCode === 'TL_INTERVIEW_FAILED' &&
    previous === 'TL_INTERVIEW';
  const submitted = path.find((s) => s.stage === 'SUBMITTED_TO_TL');
  const submittedOn =
    end === 'SUBMITTED_TO_TL' && submitted && !input.decided
      ? KYIV_DATE.format(submitted.at)
      : null;
  const handoverDueAt =
    declined && closedAt
      ? new Date(closedAt.getTime() + HANDOVER_WINDOW_SECONDS * 1000)
      : null;

  const application: ApplicationColumns = {
    tlDecidedBy: input.decided ? input.teamLeadId : null,
    tlRejectedAt: declined || interviewRejected ? closedAt : null,
    tlRemindOn: submittedOn
      ? addWorkingDays(submittedOn, TL_REMIND_WORKING_DAYS)
      : null,
    tlEscalateOn: submittedOn
      ? addWorkingDays(submittedOn, TL_ESCALATE_WORKING_DAYS)
      : null,
    closedFromStage,
    handoverDueAt,
    handoverAt: handoverDueAt,
  };

  const inWork = path.find((s) => s.stage === 'IN_WORK');
  if (input.routedIn || !inWork) return { application, interview: null };
  const base = {
    applicationId,
    kind: 'SCREENING',
    scheduledAt: inWork.at,
    interviewerId: ownerId,
    createdBy: ownerId,
    createdAt: inWork.at,
  } as const;
  if (submitted)
    return {
      application,
      interview: {
        ...base,
        id: input.interviewId,
        status: 'COMPLETED',
        meetUrl: meetUrl(applicationId),
        completedAt: submitted.at,
        updatedAt: submitted.at,
      },
    };
  if (archived && closedAt)
    return {
      application,
      interview: {
        ...base,
        id: input.interviewId,
        status: 'CANCELLED',
        meetUrl: null,
        cancelledAt: closedAt,
        updatedAt: closedAt,
      },
    };
  return {
    application,
    interview: {
      ...base,
      id: input.interviewId,
      status: 'SCHEDULED',
      meetUrl:
        (createHash('sha256').update(applicationId).digest()[0] ?? 0) % 2
          ? null
          : meetUrl(applicationId),
      updatedAt: inWork.at,
    },
  };
}
