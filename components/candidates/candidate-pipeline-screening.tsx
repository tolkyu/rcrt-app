'use client';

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
      <summary className="focus-visible:ring-ring min-h-15 cursor-pointer rounded-md focus-visible:ring-2 focus-visible:outline-none">
        <span className="text-muted-foreground block text-xs">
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
