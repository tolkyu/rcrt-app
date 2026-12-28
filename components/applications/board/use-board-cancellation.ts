import { useState, type ComponentType } from 'react';
import { findBoardCard } from '@/lib/application-board';
import { isStillAhead } from '@/lib/polygraph-cancellation';
import { requestCandidateCard } from '@/lib/queries/candidate-card';
import type {
  ApplicationBoard,
  BoardStage,
} from '@/lib/schemas/application-board';
import type { ApplicationDetail } from '@/lib/schemas/candidate-card';
import type { BoardOpening } from './board-types';

interface Found {
  readonly stage: BoardStage;
  readonly isCurrent: () => boolean;
  readonly Notice: ComponentType<{
    onClose: () => void;
    restoreFocus: () => void;
  }>;
}

export interface CancellationTicket {
  readonly read: Promise<readonly Found[]>;
  found: readonly Found[];
}

export type BoardCancellation = Found & {
  readonly applicationId: string;
  readonly version: number;
  readonly restoreFocus: () => void;
};

export function readCancellation(
  { kind, card }: BoardOpening,
  detail: Pick<ApplicationDetail, 'stage' | 'polygraph' | 'offerState'>,
): CancellationTicket | undefined {
  if (kind !== 'reject' && kind !== 'withdraw' && kind !== 'moveBack')
    return undefined;
  const scheduledAt =
    detail.stage === 'POLYGRAPH' ? detail.polygraph?.scheduledAt : null;
  const session =
    scheduledAt && isStillAhead(scheduledAt) ? scheduledAt : undefined;
  const offered =
    detail.stage === 'OFFER' &&
    (detail.offerState?.state === 'SENT' ||
      detail.offerState?.state === 'ACCEPTED');
  if (!session && !offered) return undefined;
  const telegram = requestCandidateCard(card.candidate.id).then(
    (candidate) => candidate.contacts?.telegram ?? null,
    () => null,
  );
  const polygraph =
    session &&
    import('./board-cancellation')
      .then((module) => module.readBoardCancellation(card, session, telegram))
      .then(
        (Notice): Found | null =>
          Notice && {
            stage: 'POLYGRAPH',
            isCurrent: () => isStillAhead(session),
            Notice,
          },
      )
      .catch(() => null);
  const offer =
    offered &&
    import('@/components/offer/board-offer-cancellation')
      .then((module) => module.readBoardOfferCancellation(card.id, telegram))
      .then(
        (Notice): Found | null =>
          Notice && { stage: 'OFFER', isCurrent: () => true, Notice },
      )
      .catch(() => null);
  const ticket: CancellationTicket = {
    found: [],
    read: Promise.all([polygraph, offer]).then(
      (items) => (ticket.found = items.filter((item) => !!item)),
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
      !closed && !(card?.stage === item.stage && card.version > item.version)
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
      if (!ticket) return false;
      const current = (items: readonly Found[]) =>
        items.filter((item) => item.isCurrent());
      ticket.read
        .then((items) =>
          setQueue((queued) => [
            ...queued,
            ...current(items).map((item) => ({ ...item, ...written })),
          ]),
        )
        .catch(() => undefined);
      return current(ticket.found).length > 0;
    },
    recover(
      ticket: CancellationTicket,
      written: Pick<
        BoardCancellation,
        'applicationId' | 'version' | 'restoreFocus'
      >,
      stage: string | null,
    ) {
      ticket.read
        .then((items) =>
          setQueue((queued) => [
            ...queued,
            ...items
              .filter((item) => item.stage !== stage && item.isCurrent())
              .map((item) => ({ ...item, ...written })),
          ]),
        )
        .catch(() => undefined);
    },
    dismiss(item: BoardCancellation) {
      setQueue((items) => items.filter((other) => other !== item));
    },
  };
}
