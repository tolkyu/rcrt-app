'use client';

import type { QueryClient } from '@tanstack/react-query';
import type { useTranslations } from 'next-intl';
import { lazy } from 'react';
import type { ApplicationActionCode } from '@/lib/application-actions';
import type { BoardInterviewButton } from '@/lib/application-board';
import {
  classifyPipelineFailure,
  pipelineFailureKey,
} from '@/lib/application-pipeline';
import { loadOrReload } from '@/lib/load-or-reload';
import { applicationDetailQuery } from '@/lib/queries/application-board';
import { requestCandidateOffer } from '@/lib/queries/candidate-offer';
import { candidateProbationQuery } from '@/lib/queries/candidate-probation';
import type { ApplicationDetail } from '@/lib/schemas/candidate-card';
import type { ProbationView } from '@/lib/schemas/probation';
import { toast } from '@/lib/toast';
import type { BoardActionKind, BoardOpening } from './board-types';

const loadPipelineDialog = () =>
  import('@/components/applications/pipeline-dialog');
const loadCloseShell = () =>
  import('@/components/candidates/candidate-close-shell');
const loadInterviewHost = () =>
  import('@/components/interviews/interview-dialog-host');
const loadFirstDay = () => import('./board-first-day-dialog');
const FirstDayDialog = lazy(() => loadOrReload(loadFirstDay));
const PipelineDialog = lazy(() => loadOrReload(loadPipelineDialog));
const InterviewDialogHost = lazy(() => loadOrReload(loadInterviewHost));
const CloseShell = lazy(() => loadOrReload(loadCloseShell));

const isInterviewKind = (
  kind: BoardActionKind,
): kind is 'schedule' | BoardInterviewButton =>
  kind === 'schedule' ||
  kind === 'pass' ||
  kind === 'notPass' ||
  kind === 'acceptCounter';

const ACTION_CODE = {
  start: 'START_SCREENING',
  submit: 'SUBMIT_TO_TL',
  accept: 'TL_ACCEPT',
  decline: 'TL_DECLINE',
  moveBack: 'MOVE_BACK',
  reject: 'REJECT',
  withdraw: 'WITHDRAW',
  schedule: 'SCHEDULE_TL_INTERVIEW',
  pass: 'TL_INTERVIEW_PASS',
  notPass: 'TL_INTERVIEW_REJECT',
  acceptCounter: 'TL_CONFIRM_COUNTER',
} as const satisfies Record<
  Exclude<BoardActionKind, 'confirmFirstDay'>,
  ApplicationActionCode
>;

function preloadBoardDialog(kind: BoardActionKind) {
  const chunk =
    kind === 'confirmFirstDay'
      ? loadFirstDay
      : kind === 'reject' || kind === 'withdraw'
        ? loadCloseShell
        : isInterviewKind(kind)
          ? loadInterviewHost
          : loadPipelineDialog;
  chunk().catch(() => undefined);
}

export async function readBoardOpening(
  client: QueryClient,
  opening: BoardOpening,
  {
    t,
    tBoard,
    refresh,
    wanted,
  }: {
    t: ReturnType<typeof useTranslations<'applications.pipeline'>>;
    tBoard: ReturnType<typeof useTranslations<'candidates.board'>>;
    refresh: () => void;
    wanted: () => boolean;
  },
): Promise<{
  detail: ApplicationDetail;
  initialReason: string | undefined;
  probation?: ProbationView;
} | null> {
  preloadBoardDialog(opening.kind);
  let detail: ApplicationDetail;
  let probation: ProbationView | undefined;
  try {
    detail = await client.fetchQuery(applicationDetailQuery(opening.card.id));
    if (opening.kind === 'confirmFirstDay')
      probation = await client.fetchQuery({
        ...candidateProbationQuery(detail.candidateId, detail.id),
        staleTime: 0,
      });
  } catch (error) {
    if (!wanted()) return null;
    const failure = classifyPipelineFailure(error);
    toast.error(t(pipelineFailureKey(failure, false)));
    if (failure !== 'network' && failure !== 'failed') refresh();
    return null;
  }
  if (!wanted()) return null;
  const { kind } = opening;
  if (kind === 'confirmFirstDay') {
    if (probation?.actions.some(({ action }) => action === kind))
      return { detail, initialReason: undefined, probation };
    toast.error(tBoard('drop.builtLater'));
    refresh();
    return null;
  }
  if (!detail.actions.some((item) => item.action === ACTION_CODE[kind])) {
    toast.error(tBoard('staleToast'));
    refresh();
    return null;
  }
  if (opening.kind !== 'reject' || detail.offerState?.state !== 'DECLINED')
    return { detail, initialReason: undefined };
  const offer = await requestCandidateOffer(detail.id).catch(() => null);
  if (!wanted()) return null;
  return { detail, initialReason: offer?.versions[0]?.decline?.reasonCode };
}

export default function BoardActionDialog({
  kind,
  detail,
  initialReason,
  probation,
  name,
  capture,
  onClose,
  onDone,
  onCommitted,
  onRetired,
  onCloseAutoFocus,
}: {
  kind: BoardActionKind;
  detail: ApplicationDetail;
  initialReason?: string | undefined;
  probation?: ProbationView | undefined;
  name: string;
  capture: () => { isCurrent: () => boolean };
  onClose: () => void;
  onDone: () => void;
  onCommitted: () => boolean;
  onRetired: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const shared = {
    candidate: { id: detail.candidateId, fullName: name },
    application: detail,
    openedVersion: detail.version,
    capture,
    onClose,
    onRetired,
    onCloseAutoFocus,
  };
  if (kind === 'confirmFirstDay')
    return (
      probation && (
        <FirstDayDialog
          detail={detail}
          opened={probation}
          name={name}
          capture={capture}
          onClose={onClose}
          onDone={onDone}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      )
    );
  if (kind === 'reject' || kind === 'withdraw')
    return (
      <CloseShell
        {...shared}
        kind={kind}
        initialReason={initialReason}
        onClosed={onDone}
        onCommitted={onCommitted}
      />
    );
  if (isInterviewKind(kind))
    return <InterviewDialogHost {...shared} kind={kind} onDone={onDone} />;
  return (
    <PipelineDialog
      {...shared}
      kind={kind}
      onBehalf={false}
      keepRoute
      onDone={onDone}
      onCommitted={onCommitted}
    />
  );
}
