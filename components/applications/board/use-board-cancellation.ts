import { useState } from 'react';
import { findBoardCard } from '@/lib/application-board';
import { isStillAhead } from '@/lib/polygraph-cancellation';
import type { ApplicationBoard } from '@/lib/schemas/application-board';
import type { ApplicationDetail } from '@/lib/schemas/candidate-card';
import type { readBoardCancellation } from './board-cancellation';
import type { BoardOpening } from './board-types';

type Found = Awaited<ReturnType<typeof readBoardCancellation>>;

export interface CancellationTicket {
  readonly scheduledAt: string;
  readonly read: Promise<Found>;
  found: Found;
}

export type BoardCancellation = NonNullable<Found> & {
  readonly applicationId: string;
  readonly version: number;
  readonly scheduledAt: string;
  readonly restoreFocus: () => void;
};

export function readCancellation(
  { kind, card }: BoardOpening,
  detail: Pick<ApplicationDetail, 'stage' | 'polygraph'>,
): CancellationTicket | undefined {
  const scheduledAt =
    detail.stage === 'POLYGRAPH' ? detail.polygraph?.scheduledAt : null;
  if (
    (kind !== 'reject' && kind !== 'withdraw' && kind !== 'moveBack') ||
    !scheduledAt ||
    !isStillAhead(scheduledAt)
  )
    return undefined;
  const ticket: CancellationTicket = {
    scheduledAt,
    found: null,
    read: import('./board-cancellation')
      .then((module) => module.readBoardCancellation(card, scheduledAt))
      .then(
        (found) => (ticket.found = found),
        () => null,
      ),
  };
  return ticket;
}

export function useBoardCancellation(
  board: ApplicationBoard | undefined,
  closed: boolean,
) {
  const [queue, setQueue] = useState<readonly BoardCancellation[]>([]);
  const kept = queue.filter((item) => {
    const card = findBoardCard(board, item.applicationId);
    return (
      !closed && !(card?.stage === 'POLYGRAPH' && card.version > item.version)
    );
  });
  if (kept.length !== queue.length) setQueue(kept);
  return {
    notice: kept[0],
    commit(
      ticket: CancellationTicket | undefined,
      written: Pick<
        BoardCancellation,
        'applicationId' | 'version' | 'restoreFocus'
      >,
    ) {
      if (!ticket || !isStillAhead(ticket.scheduledAt)) return false;
      const { scheduledAt } = ticket;
      ticket.read
        .then((found) => {
          if (found)
            setQueue((items) => [
              ...items,
              { ...found, ...written, scheduledAt },
            ]);
        })
        .catch(() => undefined);
      return ticket.found !== null;
    },
    dismiss(item: BoardCancellation) {
      setQueue((items) => items.filter((other) => other !== item));
    },
  };
}
