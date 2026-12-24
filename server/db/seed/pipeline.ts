import { createHash } from 'node:crypto';
import { ACTIVE_APPLICATION_STAGES } from '../../../lib/candidate-options';
import {
  CLOSED_APPLICATION_STAGES,
  HANDOVER_WINDOW_SECONDS,
  TL_ESCALATE_WORKING_DAYS,
  TL_REMIND_WORKING_DAYS,
} from '../../../lib/interview-options';
import { kyivDate } from '../../../lib/kyiv-date';
import { addWorkingDays } from '../../domain/pipeline/working-days';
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
  readonly teamLeadInterviewId: string;
  readonly ownerId: string;
  readonly teamLeadId: string | null;
  readonly end: StageStep['stage'];
  readonly reasonCode: string | null;
  readonly decided: boolean;
  readonly closedAt: Date | null;
  readonly path: readonly StageStep[];
  readonly routedIn: boolean;
}

type ActiveStage = (typeof ACTIVE_APPLICATION_STAGES)[number];
const isActiveStage = (stage: string): stage is ActiveStage =>
  ACTIVE_APPLICATION_STAGES.some((active) => active === stage);
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const HOUR = 3_600_000;
const PLANNED_AHEAD_MS = 5 * 24 * HOUR;

type Interview = Insert<typeof interview>;

function meetUrl(applicationId: string): string {
  const bytes = createHash('sha256').update(applicationId).digest();
  const letters = (from: number, length: number) =>
    Array.from(
      { length },
      (_, i) => LETTERS[(bytes[from + i] ?? 0) % LETTERS.length],
    ).join('');
  return `https://meet.google.com/${letters(0, 3)}-${letters(3, 4)}-${letters(7, 3)}`;
}

function teamLeadInterview(input: PipelineSeedInput): Interview | null {
  const { path, teamLeadId, applicationId, ownerId } = input;
  const at = path.findIndex((s) => s.stage === 'TL_INTERVIEW');
  const entered = path[at];
  if (!entered || !teamLeadId) return null;
  const base = {
    id: input.teamLeadInterviewId,
    applicationId,
    kind: 'TL_INTERVIEW',
    meetUrl: meetUrl(`tl:${applicationId}`),
    interviewerId: teamLeadId,
    createdBy: ownerId,
    createdAt: entered.at,
  } as const;
  const planned = new Date(entered.at.getTime() + PLANNED_AHEAD_MS);
  const left = path[at + 1];
  if (!left)
    return {
      ...base,
      status: 'SCHEDULED',
      scheduledAt: planned,
      updatedAt: entered.at,
    };
  const failed =
    left.stage === 'REJECTED' && input.reasonCode === 'TL_INTERVIEW_FAILED';
  if (!failed && CLOSED_APPLICATION_STAGES.some((s) => s === left.stage))
    return {
      ...base,
      status: 'CANCELLED',
      scheduledAt: planned,
      cancelledAt: left.at,
      updatedAt: left.at,
    };
  return {
    ...base,
    status: 'COMPLETED',
    scheduledAt: new Date(
      Math.max(entered.at.getTime(), left.at.getTime() - HOUR),
    ),
    result: failed ? 'REJECT' : 'PASS',
    resultRecordedBy: teamLeadId,
    resultRecordedFor: teamLeadId,
    completedAt: left.at,
    updatedAt: left.at,
  };
}

function screeningInterview(input: PipelineSeedInput): Interview | null {
  const { path, end, closedAt, applicationId, ownerId } = input;
  const inWork = path.find((s) => s.stage === 'IN_WORK');
  if (input.routedIn || !inWork) return null;
  const base = {
    id: input.interviewId,
    applicationId,
    kind: 'SCREENING',
    scheduledAt: inWork.at,
    interviewerId: ownerId,
    createdBy: ownerId,
    createdAt: inWork.at,
  } as const;
  const submitted = path.find((s) => s.stage === 'SUBMITTED_TO_TL');
  if (submitted)
    return {
      ...base,
      status: 'COMPLETED',
      meetUrl: meetUrl(applicationId),
      completedAt: submitted.at,
      updatedAt: submitted.at,
    };
  if (CLOSED_APPLICATION_STAGES.some((s) => s === end) && closedAt)
    return {
      ...base,
      status: 'CANCELLED',
      meetUrl: null,
      cancelledAt: closedAt,
      updatedAt: closedAt,
    };
  return {
    ...base,
    status: 'SCHEDULED',
    meetUrl:
      (createHash('sha256').update(applicationId).digest()[0] ?? 0) % 2
        ? null
        : meetUrl(applicationId),
    updatedAt: inWork.at,
  };
}

export function pipelineSeed(input: PipelineSeedInput): {
  application: ApplicationColumns;
  interviews: Interview[];
} {
  const { path, end, closedAt } = input;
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
      ? kyivDate(submitted.at)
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

  return {
    application,
    interviews: [screeningInterview(input), teamLeadInterview(input)].filter(
      (row) => row !== null,
    ),
  };
}
