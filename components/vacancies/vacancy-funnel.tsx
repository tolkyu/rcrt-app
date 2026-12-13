'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StageChip } from '@/components/ui/stage-chip';
import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';
import type { VacancyStageCounts } from '@/lib/schemas/vacancy-application';
import { activeApplicationTotal } from '@/lib/vacancy-application-counts';
import { FUNNEL_GRID_CLASS } from './vacancy-candidates-geometry';

export function VacancyFunnelSkeleton() {
  return (
    <div className={FUNNEL_GRID_CLASS} aria-hidden="true">
      {ACTIVE_APPLICATION_STAGES.map((stage) => (
        <Skeleton key={stage} className="rounded-lg" />
      ))}
    </div>
  );
}

export function VacancyFunnelError({
  onRetry,
  retrying,
}: {
  onRetry: () => void;
  retrying: boolean;
}) {
  const t = useTranslations('vacancies.candidates');
  const common = useTranslations('common');
  return (
    <div
      role="alert"
      className="bg-surface-muted flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-sm"
    >
      <p>{t('funnelRetry')}</p>
      <Button
        variant="secondary"
        size="sm"
        className="min-h-11"
        onClick={onRetry}
        disabled={retrying}
        aria-busy={retrying}
      >
        {common('retry')}
      </Button>
    </div>
  );
}

export function VacancyFunnel({ counts }: { counts: VacancyStageCounts }) {
  const t = useTranslations('vacancies.candidates');
  const stages = useTranslations('candidates.stages');
  const showCounts = activeApplicationTotal(counts) > 0;
  return (
    <ul
      aria-label={t('funnelLabel')}
      className={`${FUNNEL_GRID_CLASS} list-none`}
    >
      {counts.stages.map(({ stage, count }) => (
        <li
          key={stage}
          className="bg-surface-muted flex min-w-0 flex-col items-start justify-between gap-2 rounded-lg p-2"
        >
          <StageChip
            stage={stage}
            label={stages(stage)}
            className="h-auto min-h-5.5 max-w-full gap-1 px-1.5 [overflow-wrap:anywhere] whitespace-normal"
          />
          {showCounts && (
            <span className="text-foreground text-xl leading-none font-semibold tabular-nums">
              {count}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
