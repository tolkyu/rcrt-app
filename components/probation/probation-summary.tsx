import { useTranslations } from 'next-intl';
import { PROBATION_WARN_DAYS_LEFT } from '@/lib/probation-options';
import type { ProbationProgress } from '@/server/domain/probation/period';
import { cn } from '@/lib/utils';

export function useProbationLeftText() {
  const t = useTranslations('applications.probation');
  return ({ phase, daysLeft }: ProbationProgress): string => {
    if (phase === 'OVERDUE') return t('overdue');
    return phase === 'LAST_DAY' ? t('lastDay') : t('daysLeft', { n: daysLeft });
  };
}

export function ProbationSummary({
  progress,
  dayText,
}: {
  progress: ProbationProgress;
  dayText: string;
}) {
  const leftText = useProbationLeftText();
  const { day, length, daysLeft, phase } = progress;
  const overdue = phase === 'OVERDUE';
  return (
    <span
      data-probation-phase={phase}
      className="flex w-full min-w-0 flex-col gap-1"
    >
      <span
        aria-hidden="true"
        className="bg-muted block h-1.5 w-full max-w-40 overflow-hidden rounded-full"
      >
        <span
          className={cn(
            'block h-full',
            overdue
              ? 'bg-destructive'
              : daysLeft <= PROBATION_WARN_DAYS_LEFT
                ? 'bg-warning'
                : 'bg-stage-probation',
          )}
          style={{ width: `${(Math.min(day, length) / length) * 100}%` }}
        />
      </span>
      <span
        className={cn(
          'text-xs tabular-nums',
          overdue ? 'text-destructive-text' : 'text-muted-foreground',
        )}
      >
        {overdue ? leftText(progress) : `${dayText} · ${leftText(progress)}`}
      </span>
    </span>
  );
}
