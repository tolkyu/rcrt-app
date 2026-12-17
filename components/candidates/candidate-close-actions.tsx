'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { CloseKind } from '@/lib/candidate-close';

export function CandidateCloseActions({
  canReject,
  canWithdraw,
  onSelect,
}: {
  canReject: boolean;
  canWithdraw: boolean;
  onSelect: (kind: CloseKind) => void;
}) {
  const t = useTranslations('candidates.close');
  if (!canReject && !canWithdraw) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {canReject && (
        <Button
          data-close-action="reject"
          type="button"
          variant="destructive-soft"
          className="h-11 max-md:flex-1"
          onClick={() => onSelect('reject')}
        >
          {t('reject')}
        </Button>
      )}
      {canWithdraw && (
        <Button
          data-close-action="withdraw"
          type="button"
          variant="outline"
          className="h-11 max-md:flex-1"
          onClick={() => onSelect('withdraw')}
        >
          {t('withdraw')}
        </Button>
      )}
    </div>
  );
}
