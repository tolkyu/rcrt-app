'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { DATE_TIME } from '@/lib/format';
import { polygraphQueueQuery } from '@/lib/queries/polygraph-queue';
import type { PolygraphQueueItem } from '@/lib/schemas/polygraph-queue';
import { PolygraphQueueSkeleton } from './polygraph-queue-skeleton';

const BLOCK = 'border-border bg-surface rounded-xl border';
const HEADING_ID = 'polygraph-queue-heading';

const EMPTY_TEXT = {
  NONE_AT_STAGE: 'polygraph.emptyStage',
  NOTHING_TO_REVIEW: 'polygraph.emptyReview',
  NONE_ASSIGNED: 'polygraph.emptyAssigned',
} as const;

function QueueRow({ item }: { item: PolygraphQueueItem }) {
  const t = useTranslations('dashboard.tasks');
  const state = useTranslations('applications.polygraph.states');
  const format = useFormatter();
  const time = item.scheduledAt
    ? format.dateTime(new Date(item.scheduledAt), DATE_TIME)
    : null;
  const hr = item.hrName ?? state('UNASSIGNED');
  return (
    <li>
      <Link
        href={`/candidates/${item.candidateId}?app=${item.applicationId}`}
        className="hover:bg-surface-muted focus-visible:outline-ring flex min-h-14 flex-col justify-center gap-0.5 px-4 py-3 transition-colors duration-120 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid"
      >
        <span className="text-foreground text-sm font-medium [overflow-wrap:anywhere]">
          {item.candidateName ?? t('noName')}
        </span>
        <span className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {[item.vacancyNumber, item.vacancyTitle].join(' · ')}
        </span>
        <span className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {[state(item.state), time, hr]
            .filter(
              (part, index, parts) => part && parts.indexOf(part) === index,
            )
            .join(' · ')}
        </span>
      </Link>
    </li>
  );
}

export default function PolygraphQueue() {
  const t = useTranslations('dashboard');
  const load = useTranslations('applications.polygraph');
  const query = useInfiniteQuery(polygraphQueueQuery());
  if (query.isPending) return <PolygraphQueueSkeleton />;
  const heading = (
    <h2
      id={HEADING_ID}
      tabIndex={-1}
      className="text-foreground p-4 text-base font-semibold"
    >
      {t('polygraph.title')}
    </h2>
  );
  if (!query.data)
    return (
      <section aria-labelledby={HEADING_ID} className={BLOCK}>
        {heading}
        <SectionError
          title={load('loadError')}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          className="border-t py-6"
        />
      </section>
    );
  const items = query.data.pages.flatMap((page) => page.items);
  return (
    <section aria-labelledby={HEADING_ID} className={BLOCK}>
      {heading}
      {items.length === 0 ? (
        <p className="text-muted-foreground border-t px-4 py-8 text-center text-sm">
          {t(EMPTY_TEXT[query.data.pages[0]!.emptyReason ?? 'NONE_AT_STAGE'])}
        </p>
      ) : (
        <ul className="divide-border divide-y border-t">
          {items.map((item) => (
            <QueueRow key={item.applicationId} item={item} />
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <div className="border-t p-2">
          <Button
            variant="ghost"
            className="min-h-11 w-full"
            aria-disabled={query.isFetchingNextPage || undefined}
            onClick={() => {
              if (!query.isFetchingNextPage) void query.fetchNextPage();
            }}
          >
            {t('tasks.showMore')}
          </Button>
        </div>
      )}
    </section>
  );
}
