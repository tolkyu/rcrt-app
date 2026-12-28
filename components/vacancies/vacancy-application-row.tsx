'use client';

import type { Ref } from 'react';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { ProbationSummary } from '@/components/probation/probation-summary';
import { Skeleton } from '@/components/ui/skeleton';
import { StageChip } from '@/components/ui/stage-chip';
import type { VacancyApplicationItem } from '@/lib/schemas/vacancy-application';
import { APPLICATION_ROW_CLASS } from './vacancy-candidates-geometry';

export function VacancyApplicationRow({
  item,
  rowRef,
  index,
  setSize,
}: {
  item: VacancyApplicationItem;
  rowRef?: Ref<HTMLLIElement>;
  index?: number;
  setSize?: number;
}) {
  const t = useTranslations('vacancies.candidates');
  const stages = useTranslations('candidates.stages');
  const format = useFormatter();
  const name =
    item.candidate.fullName ??
    t('deletedCandidate', { number: item.candidate.number });
  const nameClass =
    'text-foreground block min-w-0 font-semibold [overflow-wrap:anywhere]';
  return (
    <li
      ref={rowRef}
      data-index={index}
      aria-posinset={index === undefined ? undefined : index + 1}
      aria-setsize={setSize}
      className="has-[a]:hover:bg-surface-muted has-[a:focus-visible]:bg-surface-muted relative"
    >
      <div className={APPLICATION_ROW_CLASS}>
        <div className="flex min-w-0 items-center gap-2">
          {item.candidate.id ? (
            <Link
              href={`/candidates/${encodeURIComponent(item.candidate.id.toLowerCase())}?app=${encodeURIComponent(item.id.toLowerCase())}`}
              prefetch={false}
              data-slot="candidate-name"
              className={`${nameClass} focus-visible:after:ring-ring outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset`}
            >
              {name}
            </Link>
          ) : (
            <span data-slot="candidate-name" className={nameClass}>
              {name}
            </span>
          )}
          {item.candidate.id && (
            <ChevronRight
              aria-hidden="true"
              className="text-muted-foreground ml-auto size-5 shrink-0 md:hidden"
            />
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <StageChip
            stage={item.stage}
            label={stages(item.stage)}
            className="h-auto min-h-5.5 max-w-full [overflow-wrap:anywhere] whitespace-normal"
          />
          {item.probation && (
            <ProbationSummary
              progress={item.probation}
              dayText={t('probation', {
                day: item.probation.day,
                length: item.probation.length,
              })}
            />
          )}
        </div>
        <p className="text-muted-foreground min-w-0 text-sm [overflow-wrap:anywhere]">
          <span className="sr-only">{t('owner')} </span>
          {item.owner.fullName}
          {!item.owner.isActive && <span> {t('inactive')}</span>}
        </p>
        <p className="text-muted-foreground text-sm tabular-nums md:text-right">
          <span className="sr-only">{t('activity')} </span>
          <time dateTime={item.lastActivityAt}>
            {format.dateTime(new Date(item.lastActivityAt), {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              timeZone: 'Europe/Kyiv',
            })}
          </time>
        </p>
      </div>
    </li>
  );
}

export function VacancyApplicationRowSkeleton() {
  return (
    <li aria-hidden="true">
      <div className={APPLICATION_ROW_CLASS}>
        <Skeleton className="h-6 w-44 max-w-full" />
        <Skeleton className="h-5.5 w-28 max-w-full" />
        <Skeleton className="h-5 w-36 max-w-full" />
        <Skeleton className="h-5 w-20 max-w-full md:ml-auto" />
      </div>
    </li>
  );
}
