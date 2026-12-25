'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

type Application = CandidateCard['applications'][number];

export default function CandidatePipelineScreening({
  screening,
}: {
  screening: Application['screening'];
}) {
  const t = useTranslations('applications.pipeline.submit');
  return (
    <details data-card-screening="" className="group text-sm break-words">
      <summary className="focus-visible:ring-ring min-h-11 cursor-pointer list-none rounded-md focus-visible:ring-2 focus-visible:outline-none md:min-h-15 group-last:md:min-h-11 [&::-webkit-details-marker]:hidden">
        <span className="text-muted-foreground flex items-center gap-1 text-xs">
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 group-open:rotate-90"
          />
          {t('summary')}
        </span>
        <span className="line-clamp-2 whitespace-pre-line group-open:line-clamp-none">
          {screening?.summary}
        </span>
      </summary>
      {screening?.notes && (
        <p className="mt-2 whitespace-pre-line">
          <span className="text-muted-foreground block text-xs">
            {t('notes')}
          </span>
          {screening.notes}
        </p>
      )}
    </details>
  );
}
