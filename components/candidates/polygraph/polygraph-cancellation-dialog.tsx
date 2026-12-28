'use client';

import CancellationDialog from '../cancellation-dialog';
import CandidatePolygraphMessage from './candidate-polygraph-message';

export default function PolygraphCancellationDialog({
  scheduledAt,
  telegram,
  onClose,
  onCloseAutoFocus,
}: {
  scheduledAt: string;
  telegram: string | null;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <CancellationDialog onClose={onClose} onCloseAutoFocus={onCloseAutoFocus}>
      <CandidatePolygraphMessage
        message={{ kind: 'CANCELLED', scheduledAt }}
        telegram={telegram}
        hideTitle
      />
    </CancellationDialog>
  );
}
