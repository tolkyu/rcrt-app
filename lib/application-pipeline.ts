import { ApiError, apiRequest } from '@/lib/api-client';
import { kyivDate } from '@/lib/kyiv-date';
import { classifyCloseFailure, type CloseFailure } from '@/lib/candidate-close';
import type {
  AcceptByTeamLeadInput,
  DeclineByTeamLeadInput,
  MoveApplicationBackInput,
  StartScreeningInput,
  SubmitToTeamLeadInput,
  UndoApplicationCloseInput,
} from '@/lib/schemas/application';

export type PipelineKind =
  'start' | 'submit' | 'accept' | 'decline' | 'moveBack' | 'undo';

const PATHS = {
  start: 'start-screening',
  submit: 'submit-to-tl',
  accept: 'tl-accept',
  decline: 'tl-decline',
  moveBack: 'move-back',
  undo: 'undo-close',
} as const satisfies Record<PipelineKind, string>;

export interface PipelineBodies {
  start: StartScreeningInput;
  submit: SubmitToTeamLeadInput;
  accept: AcceptByTeamLeadInput;
  decline: DeclineByTeamLeadInput;
  moveBack: MoveApplicationBackInput;
  undo: UndoApplicationCloseInput;
}

export type PipelineFailure =
  | CloseFailure
  | 'meetRequired'
  | 'onHold'
  | 'notOpen'
  | 'noTeamLead'
  | 'expired'
  | 'passedOn'
  | 'inGroup'
  | 'notAvailable';

const VACANCY_CONFLICTS: Readonly<Record<string, PipelineFailure>> = {
  MEET_LINK_REQUIRED: 'meetRequired',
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

/** Message key under `applications.pipeline`; an undo has its own copy for the vacancy and Team Lead refusals (D197). */
export function pipelineFailureKey(
  failure: PipelineFailure,
  undo: boolean,
):
  | `error.${Exclude<PipelineFailure, UndoOnlyFailure>}`
  | `undoErrors.${UndoTextKey}` {
  const own = undo ? UNDO_TEXT[failure] : undefined;
  if (own) return `undoErrors.${own}`;
  return failure === 'expired' ||
    failure === 'passedOn' ||
    failure === 'inGroup' ||
    failure === 'notAvailable'
    ? 'error.failed'
    : `error.${failure}`;
}

const NOTICE_DAYS = 3;
export const UNDO_DAYS = 7;

/** Kyiv calendar day `days` after the Kyiv day of `at`, as `yyyy-MM-dd`. */
export function kyivDayAfter(at: string, days: number): string {
  const day = new Date(`${kyivDate(new Date(at))}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** «Зафіксовано за вас» stays until the end of the third Kyiv calendar day after the decision (D194). */
export function onBehalfNoticeActive(decidedAt: string, now: Date): boolean {
  return kyivDate(now) <= kyivDayAfter(decidedAt, NOTICE_DAYS);
}
