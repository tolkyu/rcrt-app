'use client';

import { useTranslations } from 'next-intl';
import type { DropReason } from '@/lib/application-board';

export function useDropReason() {
  const t = useTranslations('candidates.board.drop');
  const tError = useTranslations('applications.pipeline.error');
  return (reason: DropReason): string =>
    reason === 'onHold' || reason === 'notOpen' || reason === 'noTeamLead'
      ? tError(reason)
      : t(reason);
}
