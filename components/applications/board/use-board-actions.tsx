'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import {
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import type { ApplicationActionCode } from '@/lib/application-actions';
import {
  acceptCardInBoard,
  isBoardStage,
  moveCardInBoard,
  removeCardFromBoard,
  type BoardFilters,
} from '@/lib/application-board';
import {
  classifyPipelineFailure,
  pipelineFailureKey,
} from '@/lib/application-pipeline';
import { loadOrReload } from '@/lib/load-or-reload';
import { applicationDetailQuery } from '@/lib/queries/application-board';
import { queryKeys } from '@/lib/query-keys';
import type {
  ApplicationBoard,
  BoardStage,
} from '@/lib/schemas/application-board';
import type { ApplicationDetail } from '@/lib/schemas/candidate-card';
import { toast } from '@/lib/toast';
import { moveBackTarget } from '@/server/domain/pipeline/transitions';
import { focusBoardCard } from './board-focus';
import type { BoardInterviewButton } from '@/lib/application-board';
import type { ColumnGhost } from './board-column';
import type {
  BoardActionKind,
  BoardOpening,
  OpenBoardAction,
} from './board-types';
import {
  readCancellation,
  useBoardCancellation,
  type CancellationTicket,
} from './use-board-cancellation';

const loadPipelineDialog = () =>
  import('@/components/applications/pipeline-dialog');
const loadCloseShell = () =>
  import('@/components/candidates/candidate-close-shell');
const loadInterviewHost = () =>
  import('@/components/interviews/interview-dialog-host');
const PipelineDialog = lazy(() => loadOrReload(loadPipelineDialog));
const InterviewDialogHost = lazy(() => loadOrReload(loadInterviewHost));
const CloseShell = lazy(() => loadOrReload(loadCloseShell));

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
} as const satisfies Record<BoardActionKind, ApplicationActionCode>;

const losesAccess = ({ opening, detail }: Active) =>
  opening.kind === 'moveBack' &&
  detail.actions.some(
    (item) => item.action === 'MOVE_BACK' && item.losesAccess === true,
  );

const isInterviewKind = (
  kind: BoardActionKind,
): kind is 'schedule' | BoardInterviewButton =>
  kind === 'schedule' ||
  kind === 'pass' ||
  kind === 'notPass' ||
  kind === 'acceptCounter';

function targetOf({ kind, card }: BoardOpening): BoardStage | undefined {
  switch (kind) {
    case 'start':
      return 'IN_WORK';
    case 'submit':
      return 'SUBMITTED_TO_TL';
    case 'schedule':
      return 'TL_INTERVIEW';
    case 'pass':
      return 'POLYGRAPH';
    case 'moveBack': {
      const target = moveBackTarget(card.stage);
      return target && isBoardStage(target) ? target : undefined;
    }
    default:
      return undefined;
  }
}

function focusAfter(
  reveal: (stage: BoardStage) => void,
  current: Active,
  done: boolean,
) {
  const gone = done && losesAccess(current);
  const target =
    done && !gone
      ? (targetOf(current.opening) ?? current.opening.card.stage)
      : current.opening.card.stage;
  reveal(target);
  focusBoardCard(gone ? '' : current.opening.card.id, target);
}

interface Active {
  readonly opening: BoardOpening;
  readonly detail: ApplicationDetail;
  readonly token: number;
  readonly cancellation: CancellationTicket | undefined;
}

export interface BoardGhost extends ColumnGhost {
  readonly stage: BoardStage;
}

export function useBoardActions(
  filters: BoardFilters,
  onMoved: () => void,
  reveal: (stage: BoardStage) => void,
  closed: boolean,
): {
  open: OpenBoardAction;
  dialog: ReactNode;
  notice: ReactNode;
  ghost: BoardGhost | null;
  pending: BoardOpening | null;
} {
  const client = useQueryClient();
  const t = useTranslations('applications.pipeline');
  const tBoard = useTranslations('candidates.board');
  const tCard = useTranslations('candidates.board.card');
  const [active, setActive] = useState<Active | null>(null);
  const [pending, setPending] = useState<BoardOpening | null>(null);
  const alive = useRef(true);
  const counter = useRef(0);
  const completed = useRef(false);
  const busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(() => {
    client
      .invalidateQueries({ queryKey: queryKeys.applicationsAll() })
      .catch(() => undefined);
  }, [client]);

  const load = useCallback<OpenBoardAction>(
    async (opening, wanted = () => true) => {
      const chunk =
        opening.kind === 'reject' || opening.kind === 'withdraw'
          ? loadCloseShell
          : isInterviewKind(opening.kind)
            ? loadInterviewHost
            : loadPipelineDialog;
      chunk().catch(() => undefined);
      let detail: ApplicationDetail;
      try {
        detail = await client.fetchQuery(
          applicationDetailQuery(opening.card.id),
        );
      } catch (error) {
        if (!alive.current || !wanted()) return false;
        const failure = classifyPipelineFailure(error);
        toast.error(t(pipelineFailureKey(failure, false)));
        if (failure !== 'network' && failure !== 'failed') refresh();
        return false;
      }
      if (!alive.current || !wanted()) return false;
      if (
        !detail.actions.some(
          (item) => item.action === ACTION_CODE[opening.kind],
        )
      ) {
        toast.error(tBoard('staleToast'));
        refresh();
        return false;
      }
      client.removeQueries({
        queryKey: queryKeys.candidate(detail.candidateId),
        type: 'inactive',
      });
      completed.current = false;
      counter.current += 1;
      setActive({
        opening,
        detail,
        token: counter.current,
        cancellation: readCancellation(opening, detail),
      });
      return true;
    },
    [client, refresh, t, tBoard],
  );

  const open = useCallback<OpenBoardAction>(
    async (opening, wanted = () => true) => {
      if (busy.current) return false;
      busy.current = true;
      setPending(opening);
      try {
        return await load(opening, wanted);
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [load],
  );

  const key = queryKeys.applicationBoard(filters);
  const {
    notice: cancelled,
    commit,
    dismiss,
  } = useBoardCancellation(client.getQueryData<ApplicationBoard>(key), closed);
  const latestReveal = useRef(reveal);
  useLayoutEffect(() => {
    latestReveal.current = reveal;
  });
  const revealNow = useCallback(
    (stage: BoardStage) => latestReveal.current(stage),
    [],
  );
  const close = () => setActive(null);
  const finish = (current: Active) => {
    completed.current = true;
    const target = targetOf(current.opening);
    const { id, version } = current.opening.card;
    client.setQueryData<ApplicationBoard>(key, (board) => {
      if (!board) return board;
      if (current.opening.kind === 'accept')
        return acceptCardInBoard(board, id);
      if (current.opening.kind === 'acceptCounter') return board;
      if (losesAccess(current)) return removeCardFromBoard(board, id);
      return target
        ? moveCardInBoard(board, id, {
            stage: target,
            version,
            stageEnteredAt: new Date().toISOString(),
          })
        : removeCardFromBoard(board, id);
    });
    close();
    onMoved();
  };
  const autoFocus = (current: Active) => (event: Event) => {
    event.preventDefault();
    focusAfter(reveal, current, completed.current === true);
  };
  const committed = (current: Active) => () =>
    commit(current.cancellation, {
      applicationId: current.detail.id,
      version: current.detail.version + 1,
      restoreFocus: () => focusAfter(revealNow, current, true),
    });

  const retired = () => {
    close();
    toast.error(tBoard('staleToast'));
    refresh();
  };

  let dialog: ReactNode = null;
  if (active) {
    const { opening, detail, token } = active;
    const candidate = {
      id: detail.candidateId,
      fullName: opening.card.candidate.fullName ?? tCard('unnamed'),
    };
    const capture = () => ({ isCurrent: () => alive.current });
    const identity = `${detail.id}:${opening.kind}:${token}`;
    dialog = (
      <LazyDialog open failedMessage={t('error.loadFailed')} onFailed={close}>
        {opening.kind === 'reject' || opening.kind === 'withdraw' ? (
          <CloseShell
            key={identity}
            kind={opening.kind}
            candidate={candidate}
            application={detail}
            openedVersion={detail.version}
            capture={capture}
            onClose={close}
            onClosed={() => finish(active)}
            onCommitted={committed(active)}
            onRetired={retired}
            onCloseAutoFocus={autoFocus(active)}
          />
        ) : isInterviewKind(opening.kind) ? (
          <InterviewDialogHost
            key={identity}
            kind={opening.kind}
            openedVersion={detail.version}
            candidate={candidate}
            application={detail}
            capture={capture}
            onClose={close}
            onDone={() => finish(active)}
            onRetired={retired}
            onCloseAutoFocus={autoFocus(active)}
          />
        ) : (
          <PipelineDialog
            key={identity}
            kind={opening.kind}
            onBehalf={false}
            keepRoute
            openedVersion={detail.version}
            candidate={candidate}
            application={detail}
            capture={capture}
            onClose={close}
            onDone={() => finish(active)}
            onCommitted={committed(active)}
            onRetired={retired}
            onCloseAutoFocus={autoFocus(active)}
          />
        )}
      </LazyDialog>
    );
  }
  const opening = active?.opening ?? pending;
  const notice = !active && !pending && cancelled && (
    <cancelled.Notice
      key={`${cancelled.applicationId}:${cancelled.version}`}
      scheduledAt={cancelled.scheduledAt}
      telegram={cancelled.telegram}
      restoreFocus={cancelled.restoreFocus}
      onClose={() => dismiss(cancelled)}
    />
  );
  const target = opening?.ghost ? targetOf(opening) : undefined;
  return {
    open,
    dialog,
    notice,
    pending,
    ghost:
      opening && target
        ? {
            id: opening.card.id,
            stage: target,
            name: opening.card.candidate.fullName ?? tCard('unnamed'),
          }
        : null,
  };
}
