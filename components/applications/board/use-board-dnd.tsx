'use client';

import { useTranslations } from 'next-intl';
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  daysInStage,
  dropVerdict,
  findBoardCard,
  movableCard,
  type BoardMove,
} from '@/lib/application-board';
import type {
  ApplicationBoard,
  BoardCard,
  BoardStage,
} from '@/lib/schemas/application-board';
import { BoardCardBody } from './board-card';
import { useDropReason } from './use-drop-reason';
import type { ColumnDrop } from './board-column';
import type {
  BoardDndLabels,
  BoardDndProps,
  BoardDragState,
} from './board-dnd';

const coarse = () => window.matchMedia('(pointer: coarse)').matches;

export function useBoardDnd({
  board,
  stages,
  now,
  confirms = false,
  onDrop,
}: {
  board: ApplicationBoard | undefined;
  stages: readonly BoardStage[];
  now: Date;
  confirms?: boolean;
  onDrop: (card: BoardCard, move: BoardMove) => void;
}) {
  const t = useTranslations('candidates.board');
  const tStages = useTranslations('candidates.stages');
  const tActions = useTranslations('applications.pipeline.actions');
  const tMenu = useTranslations('applications.pipeline.menu');
  const tInterview = useTranslations('applications.pipeline.interview');
  const dropReason = useDropReason();
  const tProbation = useTranslations('applications.probation.actions');
  const [Dnd, setDnd] = useState<ComponentType<BoardDndProps> | null>(null);
  const [drag, setDrag] = useState<BoardDragState | null>(null);
  const requested = useRef(false);

  const request = useCallback(() => {
    if (requested.current || coarse()) return;
    requested.current = true;
    import('./board-dnd')
      .then((module) => setDnd(() => module.default))
      .catch(() => {
        requested.current = false;
      });
  }, []);

  const intent = {
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse') request();
    },
    onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'touch') request();
    },
    onFocusCapture: request,
  };

  const labels = useMemo<BoardDndLabels>(() => {
    const card = (id: string) => findBoardCard(board, id);
    const nameOf = (value: BoardCard) =>
      value.candidate.fullName ?? t('card.unnamed');
    const action = (move: BoardMove) => {
      switch (move.kind) {
        case 'start':
        case 'submit':
        case 'schedule':
          return tActions(move.kind);
        case 'pass':
          return tInterview('pass');
        case 'confirmFirstDay':
          return tProbation('confirmFirstDay');
        case 'moveBack':
          return tMenu('moveBackTo', { stage: tStages(move.to) });
      }
    };
    const cancel = (id: string) => {
      const value = card(id);
      return value
        ? t('dnd.cancel', { stage: tStages(value.stage) })
        : undefined;
    };
    return {
      instructions: t('dnd.instructions'),
      pickup: (id) => {
        const value = card(id);
        return value
          ? t('dnd.pickup', {
              name: nameOf(value),
              stage: tStages(value.stage),
            })
          : undefined;
      },
      over: (id, stage) => {
        const value = card(id);
        if (!value || value.stage === stage) return undefined;
        const verdict = dropVerdict(value, stage, new Date(), confirms);
        return verdict.allowed
          ? t('dnd.overAllowed', {
              stage: tStages(stage),
              action: action(verdict.move),
            })
          : t('dnd.overForbidden', {
              stage: tStages(stage),
              reason: verdict.reason ? dropReason(verdict.reason) : '',
            });
      },
      drop: (id, stage) => {
        const value = card(id);
        if (!value) return undefined;
        const verdict = dropVerdict(value, stage, new Date(), confirms);
        return verdict.allowed
          ? t('dnd.drop', { action: action(verdict.move), name: nameOf(value) })
          : cancel(id);
      },
      cancel,
    };
  }, [
    board,
    confirms,
    dropReason,
    t,
    tStages,
    tActions,
    tMenu,
    tInterview,
    tProbation,
  ]);

  const dragged = drag ? findBoardCard(board, drag.cardId) : undefined;
  const dropFor = (stage: BoardStage): ColumnDrop => {
    if (!dragged || dragged.stage === stage) return 'idle';
    return dropVerdict(dragged, stage, new Date(), confirms).allowed
      ? 'allowed'
      : 'forbidden';
  };
  const reasonFor = (stage: BoardStage): string | null => {
    if (!dragged || drag?.over !== stage) return null;
    const verdict = dropVerdict(dragged, stage, new Date(), confirms);
    return !verdict.allowed && verdict.reason
      ? dropReason(verdict.reason)
      : null;
  };

  const cards = board?.columns.flatMap((column) => column.items) ?? [];
  const layer: ReactNode = Dnd ? (
    <Dnd
      cards={cards}
      stages={stages}
      movable={(card) => movableCard(card, confirms)}
      labels={labels}
      activeId={drag?.cardId ?? null}
      overlay={(id) => {
        const value = findBoardCard(board, id);
        return value ? (
          <div className="border-border bg-surface w-72 cursor-grabbing rounded-xl border p-3 shadow-lg">
            <BoardCardBody
              card={value}
              days={daysInStage(value.stageEnteredAt, now)}
            />
          </div>
        ) : null;
      }}
      onState={setDrag}
      onDrop={(id, stage) => {
        const value = findBoardCard(board, id);
        if (!value) return;
        const verdict = dropVerdict(value, stage, new Date(), confirms);
        if (verdict.allowed) onDrop(value, verdict.move);
      }}
    />
  ) : null;

  return {
    intent,
    layer,
    draggingId: drag?.cardId ?? null,
    dropFor,
    reasonFor,
  };
}
