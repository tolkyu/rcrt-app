'use client';

import { lazy, Suspense } from 'react';
import { PolygraphCancellationFallback } from '@/components/candidates/polygraph-cancellation-fallback';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { isPermittedSession } from '@/lib/polygraph-cancellation';
import { requestCandidateCard } from '@/lib/queries/candidate-card';
import { requestPolygraphPlanning } from '@/lib/queries/candidate-polygraph';
import type { BoardCard } from '@/lib/schemas/application-board';

const loadDialog = () =>
  import('@/components/candidates/polygraph/polygraph-cancellation-dialog');
const CancellationDialog = lazy(loadDialog);

function BoardCancellationNotice({
  scheduledAt,
  telegram,
  onClose,
  restoreFocus,
}: {
  scheduledAt: string;
  telegram: string | null;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  return (
    <LoadBoundary
      fallback={
        <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md shadow-lg">
          <PolygraphCancellationFallback
            scheduledAt={scheduledAt}
            onClose={() => {
              onClose();
              restoreFocus();
            }}
          />
        </div>
      }
    >
      <Suspense fallback={null}>
        <CancellationDialog
          scheduledAt={scheduledAt}
          telegram={telegram}
          onClose={onClose}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        />
      </Suspense>
    </LoadBoundary>
  );
}

export async function readBoardCancellation(
  card: BoardCard,
  scheduledAt: string,
) {
  loadDialog().catch(() => undefined);
  const [planning, telegram] = await Promise.all([
    requestPolygraphPlanning(card.id),
    requestCandidateCard(card.candidate.id).then(
      (candidate) => candidate.contacts?.telegram ?? null,
      () => null,
    ),
  ]);
  return isPermittedSession(planning.cancellation?.scheduledAt, scheduledAt)
    ? { telegram, Notice: BoardCancellationNotice }
    : null;
}
