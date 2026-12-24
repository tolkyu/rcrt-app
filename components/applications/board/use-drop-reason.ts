'use client';

import { useTranslations } from 'next-intl';
import { BLOCK_TEXT } from '@/lib/application-actions';
import type { DropReason } from '@/lib/application-board';

export function useDropReason() {
  const t = useTranslations('candidates.board.drop');
  const tPipeline = useTranslations('applications.pipeline');
  return (reason: DropReason): string => {
    if (reason === 'moveBackClosed') return tPipeline('error.moveBackClosed');
    return reason in BLOCK_TEXT
      ? tPipeline(BLOCK_TEXT[reason as keyof typeof BLOCK_TEXT])
      : t(
          reason as Exclude<
            DropReason,
            'moveBackClosed' | keyof typeof BLOCK_TEXT
          >,
        );
  };
}
