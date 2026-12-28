'use client';

import { useRef } from 'react';
import CancellationDialog from '@/components/candidates/cancellation-dialog';
import { requestCandidateOffer } from '@/lib/queries/candidate-offer';
import OfferCancellationMessage from './offer-cancellation-message';

export async function readBoardOfferCancellation(
  applicationId: string,
  telegram: Promise<string | null>,
) {
  const [offer, handle] = await Promise.all([
    requestCandidateOffer(applicationId),
    telegram,
  ]);
  const letterDate = offer.cancellation?.letterDate;
  if (!letterDate) return null;
  return function BoardOfferCancellation({
    onClose,
    restoreFocus,
  }: {
    onClose: () => void;
    restoreFocus: () => void;
  }) {
    const closedByUser = useRef(false);
    return (
      <CancellationDialog
        onClose={() => {
          closedByUser.current = true;
          onClose();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (closedByUser.current) restoreFocus();
        }}
      >
        <OfferCancellationMessage
          letterDate={letterDate}
          telegram={handle}
          hideTitle
        />
      </CancellationDialog>
    );
  };
}
