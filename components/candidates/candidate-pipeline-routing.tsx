'use client';

import { ArrowRightLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { CandidateCardApplication } from '@/lib/schemas/candidate-card';

export default function CandidatePipelineRouting({
  chain,
}: {
  chain: NonNullable<CandidateCardApplication['chain']>;
}) {
  const t = useTranslations('applications.routing');
  return (
    <p className="text-muted-foreground flex items-start gap-2 text-sm">
      <ArrowRightLeft aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">
        {t('chain', { from: chain.fromName, to: chain.toName })}
      </span>
    </p>
  );
}
