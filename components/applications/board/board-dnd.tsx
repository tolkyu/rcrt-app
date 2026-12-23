'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { isBoardStage } from '@/lib/application-board';
import type { BoardCard, BoardStage } from '@/lib/schemas/application-board';
import { columnDomId } from './board-stage-meta';

export interface BoardDragState {
  readonly cardId: string;
  readonly over: BoardStage | null;
}

export interface BoardDndLabels {
  readonly instructions: string;
  readonly pickup: (cardId: string) => string | undefined;
  readonly over: (cardId: string, stage: BoardStage) => string | undefined;
  readonly drop: (cardId: string, stage: BoardStage) => string | undefined;
  readonly cancel: (cardId: string) => string | undefined;
}

export interface BoardDndProps {
  readonly cards: readonly BoardCard[];
  readonly stages: readonly BoardStage[];
  readonly movable: (card: BoardCard) => boolean;
  readonly labels: BoardDndLabels;
  readonly activeId: string | null;
  readonly overlay: (cardId: string) => ReactNode;
  readonly onState: (state: BoardDragState | null) => void;
  readonly onDrop: (cardId: string, stage: BoardStage) => void;
}

interface SyntheticLike {
  readonly nativeEvent: Event;
  readonly target: EventTarget | null;
  readonly preventDefault: () => void;
}

const EVENTS = { onMouseDown: 'mousedown', onKeyDown: 'keydown' } as const;

const collision: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args);

const columnHop: KeyboardCoordinateGetter = (
  event,
  { context: { droppableRects, droppableContainers, collisionRect } },
) => {
  if (!collisionRect) return undefined;
  const step =
    event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
  if (step === 0) return undefined;
  event.preventDefault();
  const rects = droppableContainers
    .getEnabled()
    .flatMap((container) => {
      const rect = droppableRects.get(container.id);
      return rect ? [rect] : [];
    })
    .sort((a, b) => a.left - b.left);
  const centre = collisionRect.left + collisionRect.width / 2;
  const current = rects.findIndex(
    (rect) => centre >= rect.left && centre <= rect.left + rect.width,
  );
  const next = rects[Math.min(Math.max(current + step, 0), rects.length - 1)];
  if (!next) return undefined;
  return {
    x: next.left + (next.width - collisionRect.width) / 2,
    y: next.top,
  };
};

interface Attached {
  readonly node: Element;
  readonly detach: () => void;
}

function useAttach(
  find: () => Element | null,
  attach: (node: Element) => () => void,
) {
  const attached = useRef<Attached | null>(null);
  useEffect(() => {
    const node = find();
    if (node === (attached.current?.node ?? null)) return;
    attached.current?.detach();
    attached.current = node ? { node, detach: attach(node) } : null;
  });
  useEffect(
    () => () => {
      attached.current?.detach();
      attached.current = null;
    },
    [],
  );
}

function DraggableAttach({ id }: { id: string }) {
  const { setNodeRef, setActivatorNodeRef, listeners, attributes } =
    useDraggable({ id });
  const latest = useRef(listeners);
  useEffect(() => {
    latest.current = listeners;
  });
  const describedBy = attributes['aria-describedby'];
  const roleDescription = attributes['aria-roledescription'];
  useAttach(
    () =>
      document.querySelector(
        `[data-board-card="${CSS.escape(id)}"] [data-board-link]`,
      ),
    (link) => {
      const item = link.closest<HTMLElement>('[data-board-card]');
      if (!item || !(link instanceof HTMLElement)) return () => undefined;
      setNodeRef(item);
      setActivatorNodeRef(link);
      link.setAttribute('aria-roledescription', roleDescription);
      if (describedBy) link.setAttribute('aria-describedby', describedBy);
      const handlers = Object.entries(EVENTS).map(([name, type]) => {
        const handler = (event: Event) => {
          const target = latest.current?.[name];
          if (typeof target !== 'function') return;
          const wrapped: SyntheticLike = {
            nativeEvent: event,
            target: event.target,
            preventDefault: () => event.preventDefault(),
          };
          target(wrapped);
        };
        link.addEventListener(type, handler);
        return [type, handler] as const;
      });
      return () => {
        for (const [type, handler] of handlers)
          link.removeEventListener(type, handler);
        link.removeAttribute('aria-describedby');
        link.removeAttribute('aria-roledescription');
        setNodeRef(null);
        setActivatorNodeRef(null);
      };
    },
  );
  return null;
}

function DroppableAttach({ stage }: { stage: BoardStage }) {
  const { setNodeRef } = useDroppable({ id: stage });
  useAttach(
    () => document.getElementById(columnDomId(stage)),
    (node) => {
      if (node instanceof HTMLElement) setNodeRef(node);
      return () => setNodeRef(null);
    },
  );
  return null;
}

export function swallowNextClick() {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const stop = () => {
    window.removeEventListener('click', swallow, true);
    window.removeEventListener('mouseup', release, true);
    window.removeEventListener('mousedown', stop, true);
    window.removeEventListener('keydown', stop, true);
  };
  const release = () => setTimeout(stop, 0);
  window.addEventListener('click', swallow, true);
  window.addEventListener('mouseup', release, true);
  window.addEventListener('mousedown', stop, true);
  setTimeout(() => window.addEventListener('keydown', stop, true), 0);
}

export default function BoardDnd({
  cards,
  stages,
  movable,
  labels,
  activeId,
  overlay,
  onState,
  onDrop,
}: BoardDndProps) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: columnHop,
      keyboardCodes: {
        start: ['Space'],
        cancel: ['Escape'],
        end: ['Space', 'Enter'],
      },
    }),
  );
  const announcements = useMemo<Announcements>(
    () => ({
      onDragStart: ({ active }) => labels.pickup(String(active.id)),
      onDragOver: ({ active, over }) =>
        over && isBoardStage(over.id)
          ? labels.over(String(active.id), over.id)
          : undefined,
      onDragEnd: ({ active, over }) =>
        over && isBoardStage(over.id)
          ? labels.drop(String(active.id), over.id)
          : labels.cancel(String(active.id)),
      onDragCancel: ({ active }) => labels.cancel(String(active.id)),
    }),
    [labels],
  );
  const stageOf = (id: string | number | undefined | null) =>
    isBoardStage(id) ? id : null;
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: labels.instructions },
      }}
      onDragStart={({ active }: DragStartEvent) => {
        onState({ cardId: String(active.id), over: null });
      }}
      onDragOver={({ active, over }: DragOverEvent) =>
        onState({ cardId: String(active.id), over: stageOf(over?.id) })
      }
      onDragEnd={({ active, over }: DragEndEvent) => {
        onState(null);
        const stage = stageOf(over?.id);
        if (stage) onDrop(String(active.id), stage);
      }}
      onDragCancel={({ activatorEvent }) => {
        onState(null);
        if (activatorEvent instanceof MouseEvent) swallowNextClick();
      }}
    >
      {cards.filter(movable).map((card) => (
        <DraggableAttach key={`${card.id}:${card.stage}`} id={card.id} />
      ))}
      {stages.map((stage) => (
        <DroppableAttach key={stage} stage={stage} />
      ))}
      <DragOverlay dropAnimation={null}>
        {activeId ? overlay(activeId) : null}
      </DragOverlay>
    </DndContext>
  );
}
