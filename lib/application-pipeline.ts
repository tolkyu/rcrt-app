import { ApiError, apiRequest } from '@/lib/api-client';
import { kyivDate } from '@/lib/kyiv-date';
import { classifyCloseFailure, type CloseFailure } from '@/lib/candidate-close';
import type {
  AcceptByTeamLeadInput,
  DeclineByTeamLeadInput,
  MoveApplicationBackInput,
  StartScreeningInput,
  SubmitToTeamLeadInput,
} from '@/lib/schemas/application';

export type PipelineKind =
  'start' | 'submit' | 'accept' | 'decline' | 'moveBack';

const PATHS = {
  start: 'start-screening',
  submit: 'submit-to-tl',
  accept: 'tl-accept',
  decline: 'tl-decline',
  moveBack: 'move-back',
} as const satisfies Record<PipelineKind, string>;

export interface PipelineBodies {
  start: StartScreeningInput;
  submit: SubmitToTeamLeadInput;
  accept: AcceptByTeamLeadInput;
  decline: DeclineByTeamLeadInput;
  moveBack: MoveApplicationBackInput;
}

export type PipelineFailure =
  CloseFailure | 'meetRequired' | 'onHold' | 'notOpen' | 'noTeamLead';

const VACANCY_CONFLICTS: Readonly<Record<string, PipelineFailure>> = {
  MEET_LINK_REQUIRED: 'meetRequired',
  VACANCY_ON_HOLD: 'onHold',
  VACANCY_NOT_OPEN: 'notOpen',
  VACANCY_HAS_NO_TEAM_LEAD: 'noTeamLead',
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

const NOTICE_DAYS = 3;

/** «Зафіксовано за вас» stays until the end of the third Kyiv calendar day after the decision (D194). */
export function onBehalfNoticeActive(decidedAt: string, now: Date): boolean {
  const lastDay = new Date(`${kyivDate(new Date(decidedAt))}T00:00:00Z`);
  lastDay.setUTCDate(lastDay.getUTCDate() + NOTICE_DAYS);
  return kyivDate(now) <= lastDay.toISOString().slice(0, 10);
}
