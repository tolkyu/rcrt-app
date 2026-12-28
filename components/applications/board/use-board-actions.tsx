'use client';

import { applicationDetailQuery } from '@/lib/queries/application-board';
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
import {
  acceptCardInBoard,
  isBoardStage,
  moveCardInBoard,
  removeCardFromBoard,
  type BoardFilters,
} from '@/lib/application-board';
import { loadOrReload } from '@/lib/load-or-reload';
import { queryKeys } from '@/lib/query-keys';
import type {
  ApplicationBoard,
  BoardStage,
} from '@/lib/schemas/application-board';
import type { ApplicationDetail } from '@/lib/schemas/candidate-card';
import type { ProbationView } from '@/lib/schemas/probation';
import { toast } from '@/lib/toast';
import { moveBackTarget } from '@/server/domain/pipeline/transitions';
import { focusBoardCard } from './board-focus';
import type { ColumnGhost } from './board-column';
import type { BoardOpening, OpenBoardAction } from './board-types';
import {
  readCancellation,
  useBoardCancellation,
  type CancellationTicket,
} from './use-board-cancellation';

const loadActionDialog = () => import('./board-action-dialog');
const BoardActionDialog = lazy(() => loadOrReload(loadActionDialog));

const losesAccess = ({ opening, detail }: Active) =>
  opening.kind === 'moveBack' &&
  detail.actions.some(
    (item) => item.action === 'MOVE_BACK' && item.losesAccess === true,
  );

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
    case 'confirmFirstDay':
      return 'PROBATION';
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
  readonly initialReason: string | undefined;
  readonly probation: ProbationView | undefined;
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
  const submitted = useRef<number | null>(null);
  const counter = useRef(0);
  const completed = useRef(false);
  const busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    loadActionDialog().catch(() => undefined);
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
      const actions = await loadOrReload(loadActionDialog).catch(() => null);
      if (!actions) {
        if (alive.current && wanted()) toast.error(t('error.loadFailed'));
        return false;
      }
      const read = await actions.readBoardOpening(client, opening, {
        t,
        tBoard,
        refresh,
        wanted: () => alive.current && wanted(),
      });
      if (!read) return false;
      const { detail, initialReason, probation } = read;
      client.removeQueries({
        queryKey: queryKeys.candidate(detail.candidateId),
        type: 'inactive',
      });
      completed.current = false;
      counter.current += 1;
      setActive({
        opening,
        detail,
        initialReason,
        probation,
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
    recover,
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

  const abandon = (current: Active) => {
    close();
    const ticket = current.cancellation;
    if (submitted.current !== current.token || !ticket || completed.current)
      return;
    submitted.current = null;
    const { id, version } = current.detail;
    refresh();
    client
      .fetchQuery({ ...applicationDetailQuery(id), staleTime: 0 })
      .then((detail) =>
        recover(
          ticket,
          {
            applicationId: id,
            version: version + 1,
            restoreFocus: () => focusAfter(revealNow, current, true),
          },
          detail.stage,
        ),
      )
      .catch(() => undefined);
  };
  const retired = (current: Active) => {
    abandon(current);
    toast.error(tBoard('staleToast'));
    refresh();
  };

  let dialog: ReactNode = null;
  if (active) {
    const { opening, detail, token } = active;
    dialog = (
      <LazyDialog open failedMessage={t('error.loadFailed')} onFailed={close}>
        <BoardActionDialog
          key={`${detail.id}:${opening.kind}:${token}`}
          kind={opening.kind}
          detail={detail}
          initialReason={active.initialReason}
          probation={active.probation}
          name={opening.card.candidate.fullName ?? tCard('unnamed')}
          capture={() => {
            submitted.current = active.token;
            return { isCurrent: () => alive.current };
          }}
          onClose={() => abandon(active)}
          onDone={() => finish(active)}
          onCommitted={committed(active)}
          onRetired={() => retired(active)}
          onCloseAutoFocus={autoFocus(active)}
        />
      </LazyDialog>
    );
  }
  const opening = active?.opening ?? pending;
  const notice = !active && !pending && cancelled && (
    <cancelled.Notice
      key={`${cancelled.applicationId}:${cancelled.version}:${cancelled.stage}`}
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
