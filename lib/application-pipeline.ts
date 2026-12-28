import { ApiError, apiRequest } from '@/lib/api-client';
import { classifyCloseFailure, type CloseFailure } from '@/lib/candidate-close';
import type {
  AcceptByTeamLeadInput,
  DeclineByTeamLeadInput,
  ForceMoveApplicationInput,
  MoveApplicationBackInput,
  StartScreeningInput,
  SubmitToTeamLeadInput,
  UndoApplicationCloseInput,
} from '@/lib/schemas/application';
import type {
  ChangeScreeningInput,
  InterviewNoShowInput,
  InterviewPassInput,
  InterviewRejectInput,
  InterviewUpdateInput,
  RescheduleAcceptCounterInput,
  RescheduleConfirmInput,
  RescheduleProposalInput,
  ScheduleTlInterviewInput,
} from '@/lib/schemas/interview';

export type PipelineFormKind =
  'start' | 'submit' | 'accept' | 'decline' | 'moveBack' | 'undo' | 'forceMove';

export type InterviewKind =
  | 'schedule'
  | 'pass'
  | 'notPass'
  | 'changeScreening'
  | 'noShowCandidate'
  | 'noShowTl'
  | 'requestTime'
  | 'counterTime'
  | 'changeTime'
  | 'confirmTime'
  | 'acceptCounter';

export type PipelineKind = PipelineFormKind | InterviewKind;

export const isFormKind = (kind: PipelineKind): kind is PipelineFormKind =>
  [
    'start',
    'submit',
    'accept',
    'decline',
    'moveBack',
    'undo',
    'forceMove',
  ].includes(kind);

const PATHS = {
  start: 'start-screening',
  submit: 'submit-to-tl',
  accept: 'tl-accept',
  decline: 'tl-decline',
  moveBack: 'move-back',
  undo: 'undo-close',
  forceMove: 'force-move',
  schedule: 'schedule-tl-interview',
  pass: 'interview-pass',
  notPass: 'interview-reject',
  changeScreening: 'change-screening',
  noShowCandidate: 'interview-no-show',
  noShowTl: 'interview-no-show',
  requestTime: 'reschedule-request',
  counterTime: 'reschedule-counter',
  changeTime: 'interview-update',
  confirmTime: 'reschedule-confirm',
  acceptCounter: 'reschedule-accept-counter',
} as const satisfies Record<PipelineKind, string>;

export interface PipelineBodies {
  start: StartScreeningInput;
  submit: SubmitToTeamLeadInput;
  accept: AcceptByTeamLeadInput;
  decline: DeclineByTeamLeadInput;
  moveBack: MoveApplicationBackInput;
  undo: UndoApplicationCloseInput;
  forceMove: ForceMoveApplicationInput;
  schedule: ScheduleTlInterviewInput;
  pass: InterviewPassInput;
  notPass: InterviewRejectInput;
  changeScreening: ChangeScreeningInput;
  noShowCandidate: InterviewNoShowInput;
  noShowTl: InterviewNoShowInput;
  requestTime: RescheduleProposalInput;
  counterTime: RescheduleProposalInput;
  changeTime: InterviewUpdateInput;
  confirmTime: RescheduleConfirmInput;
  acceptCounter: RescheduleAcceptCounterInput;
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
  | 'polygraphRequired'
  | 'expired'
  | 'passedOn'
  | 'inGroup'
  | 'notAvailable';

const VACANCY_CONFLICTS: Readonly<Record<string, PipelineFailure>> = {
  MEET_LINK_REQUIRED: 'meetRequired',
  INTERVIEW_NOT_HELD: 'notHeld',
  TL_NOT_ACCEPTED: 'tlNotAccepted',
  SLOT_IN_PAST: 'timeInPast',
  VACANCY_ON_HOLD: 'onHold',
  VACANCY_NOT_OPEN: 'notOpen',
  VACANCY_HAS_NO_TEAM_LEAD: 'noTeamLead',
  POLYGRAPH_MANDATORY: 'polygraphRequired',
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
