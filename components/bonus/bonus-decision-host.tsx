'use client';

import { lazy } from 'react';
import { useTranslations } from 'next-intl';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import type { BonusDecision } from './bonus-decision';

const BonusDecisionDialog = lazy(() =>
  import('./bonus-decision-dialog').then((module) => ({
    default: module.BonusDecisionDialog,
  })),
);

export function BonusDecisionHost({
  decision,
  onClose,
  onCloseAutoFocus,
}: {
  decision: BonusDecision | null;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('bonus');
  return (
    <LazyDialog
      open={decision !== null}
      failedMessage={t('loadError')}
      onFailed={onClose}
    >
      {decision && (
        <BonusDecisionDialog
          decision={decision}
          onClose={onClose}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      )}
    </LazyDialog>
  );
}
