'use client';
import { useTranslations } from 'next-intl';
import type { StatisticsSummary } from '@/lib/schemas/statistics';
import {
  countChange,
  formatCountChange,
  formatStatisticsDay,
} from '@/lib/statistics-format';

export function StatisticsCards({ data }: { data: StatisticsSummary }) {
  const t = useTranslations('statistics');
  return (
    <section aria-label={t('numbers')}>
      <p className="text-muted-foreground mb-4 text-sm">
        {t('comparison', {
          from: formatStatisticsDay(data.period.previousFrom),
          to: formatStatisticsDay(data.period.previousTo),
        })}
      </p>
      <dl className="grid gap-4 sm:grid-cols-3">
        {(['added', 'hired', 'passed'] as const).map((metric) => {
          const value = data[metric];
          const change = countChange(value.value, value.previous);
          return (
            <div
              key={metric}
              className="bg-surface min-h-40 rounded-xl border p-5"
            >
              <dt className="text-muted-foreground text-sm">
                {t(`cards.${metric}`)}
              </dt>
              <dd className="my-3 text-3xl font-semibold tabular-nums">
                {value.value.toLocaleString('uk-UA')}
              </dd>
              <dd className="text-muted-foreground text-sm">
                {change === null ? (
                  t('noComparison')
                ) : (
                  <span
                    className={
                      change > 0
                        ? 'text-success-text'
                        : change < 0
                          ? 'text-error'
                          : undefined
                    }
                  >
                    {change > 0 ? '↑ ' : change < 0 ? '↓ ' : ''}
                    {formatCountChange(change)}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {data.added.value === 0 &&
        data.hired.value === 0 &&
        data.passed.value === 0 && (
          <p className="text-muted-foreground mt-6 text-sm">{t('empty')}</p>
        )}
    </section>
  );
}
