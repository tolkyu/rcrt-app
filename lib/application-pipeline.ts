import { ApiError, apiRequest } from '@/lib/api-client';
import { classifyCloseFailure, type CloseFailure } from '@/lib/candidate-close';
import type {
  AcceptByTeamLeadInput,
  DeclineByTeamLeadInput,
  MoveApplicationBackInput,
  StartScreeningInput,
  SubmitToTeamLeadInput,
  UndoApplicationCloseInput,
} from '@/lib/schemas/application';
import type { ScheduleTlInterviewInput } from '@/lib/schemas/interview';

export type PipelineKind =
  'start' | 'submit' | 'accept' | 'decline' | 'moveBack' | 'undo' | 'schedule';

export type PipelineFormKind = Exclude<PipelineKind, 'schedule'>;

const PATHS = {
  start: 'start-screening',
  submit: 'submit-to-tl',
  accept: 'tl-accept',
  decline: 'tl-decline',
  moveBack: 'move-back',
  undo: 'undo-close',
  schedule: 'schedule-tl-interview',
} as const satisfies Record<PipelineKind, string>;

export interface PipelineBodies {
  start: StartScreeningInput;
  submit: SubmitToTeamLeadInput;
  accept: AcceptByTeamLeadInput;
  decline: DeclineByTeamLeadInput;
  moveBack: MoveApplicationBackInput;
  undo: UndoApplicationCloseInput;
  schedule: ScheduleTlInterviewInput;
}

export type PipelineFailure =
  | CloseFailure
  | 'meetRequired'
  | 'notHeld'
  | 'tlNotAccepted'
  | 'timeInPast'
  | 'onHold'
  | 'notOpen'
  | 'noTeamLead'
  | 'expired'
  | 'passedOn'
  | 'inGroup'
  | 'notAvailable';

const VACANCY_CONFLICTS: Readonly<Record<string, PipelineFailure>> = {
  MEET_LINK_REQUIRED: 'meetRequired',
  INTERVIEW_NOT_HELD: 'notHeld',
  TL_NOT_ACCEPTED: 'tlNotAccepted',
  VACANCY_ON_HOLD: 'onHold',
  VACANCY_NOT_OPEN: 'notOpen',
  VACANCY_HAS_NO_TEAM_LEAD: 'noTeamLead',
  UNDO_WINDOW_EXPIRED: 'expired',
  PASSED_ON_TO_NEXT_TL: 'passedOn',
  ACTIVE_APPLICATION_IN_GROUP: 'inGroup',
  UNDO_NOT_AVAILABLE: 'notAvailable',
};

export function classifyPipelineFailure(error: unknown): PipelineFailure {
  if (error instanceof ApiError && error.status === 409)
    return VACANCY_CONFLICTS[error.code] ?? classifyCloseFailure(error);
  if (
    error instanceof ApiError &&
    error.fieldErrors.some(({ code }) => code === 'time_in_past')
  )
    return 'timeInPast';
  return classifyCloseFailure(error);
}

export const RETIRING_FAILURES: readonly PipelineFailure[] = [
  'stale',
  'forbidden',
  'gone',
  'mfaRequired',
  'expired',
  'passedOn',
  'inGroup',
  'notAvailable',
];

export async function pipelineRequest<K extends PipelineKind>(
  applicationId: string,
  kind: K,
  body: PipelineBodies[K],
  key: string,
  current: () => boolean,
) {
  const { applicationSchema } = await import('@/lib/schemas/application');
  if (!current()) throw new DOMException('Retired operation', 'AbortError');
  return apiRequest(
    `/applications/${encodeURIComponent(applicationId)}/${PATHS[kind]}`,
    {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
      schema: applicationSchema,
    },
  );
}

type UndoOnlyFailure = 'expired' | 'passedOn' | 'inGroup' | 'notAvailable';
type UndoTextKey = UndoOnlyFailure | 'vacancyClosed' | 'noTeamLead';

const UNDO_TEXT: Readonly<Partial<Record<PipelineFailure, UndoTextKey>>> = {
  expired: 'expired',
  passedOn: 'passedOn',
  inGroup: 'inGroup',
  notAvailable: 'notAvailable',
  notOpen: 'vacancyClosed',
  noTeamLead: 'noTeamLead',
};

export function pipelineFailureKey(
  failure: PipelineFailure,
  undo: boolean,
  moveBack = false,
):
  | 'error.moveBackClosed'
  | `error.${Exclude<PipelineFailure, UndoOnlyFailure>}`
  | `undoErrors.${UndoTextKey}` {
  const own = undo ? UNDO_TEXT[failure] : undefined;
  if (own) return `undoErrors.${own}`;
  if (moveBack && failure === 'notOpen') return 'error.moveBackClosed';
  return failure === 'expired' ||
    failure === 'passedOn' ||
    failure === 'inGroup' ||
    failure === 'notAvailable'
    ? 'error.failed'
    : `error.${failure}`;
}
