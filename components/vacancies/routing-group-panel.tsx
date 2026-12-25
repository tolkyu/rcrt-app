'use client';

import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatBoardVacancyNumber } from '@/lib/application-board';
import { vacancyRoutingGroupQuery } from '@/lib/queries/vacancy-routing-group';
import type { RoutingGroup } from '@/lib/schemas/routing-group';
import { cn } from '@/lib/utils';

type Row = RoutingGroup['items'][number];

const HEADING_ID = 'vacancy-routing-group';

function GroupRow({
  row,
  position,
  current,
}: {
  row: Row;
  position: number;
  current: boolean;
}) {
  const t = useTranslations('vacancies.routingGroup');
  const priorityText = useTranslations('vacancies.priorityOverride');
  const name = `${formatBoardVacancyNumber(String(row.publicNo))} · ${row.title}`;
  const skip =
    row.skip === 'FULL'
      ? t('full')
      : row.skip === 'NO_TEAM_LEAD'
        ? t(row.teamLeadName === null ? 'recruiterVacancy' : 'inactiveLead')
        : null;
  return (
    <li
      aria-current={current ? 'true' : undefined}
      className={cn(
        'border-border flex min-w-0 gap-3 rounded-lg border p-3 text-sm',
        current && 'bg-surface-muted',
      )}
    >
      <span className="text-muted-foreground w-5 shrink-0 tabular-nums">
        {position}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1 [overflow-wrap:anywhere]">
        <div className="flex w-full min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1">
          {row.canOpen && !current ? (
            <Link
              href={`/vacancies/${row.vacancyId}`}
              className="text-link -my-3 inline-flex min-h-11 min-w-0 items-center font-medium underline-offset-4 hover:underline"
            >
              {name}
            </Link>
          ) : (
            <span className="min-w-0 font-medium">{name}</span>
          )}
          {current && (
            <span className="text-muted-foreground-strong font-medium">
              {t('current')}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {row.teamLeadName !== null && <span>{row.teamLeadName}</span>}
          {row.priority === null ? (
            <span className="text-muted-foreground">
              {priorityText('none')}
            </span>
          ) : (
            <Badge
              tone={row.prioritySource === 'VACANCY' ? 'brand' : 'neutral'}
            >
              {priorityText('value', { priority: row.priority })}
            </Badge>
          )}
        </div>
        {row.prioritySource !== null && (
          <span className="text-muted-foreground">
            {priorityText(
              row.prioritySource === 'VACANCY' ? 'overridden' : 'inherited',
            )}
          </span>
        )}
        {skip && (
          <span className="text-warning-text flex items-center gap-1.5">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            {skip}
          </span>
        )}
      </div>
    </li>
  );
}

export function RoutingGroupPanel({ vacancyId }: { vacancyId: string }) {
  const settingsText = useTranslations('settings.priorities');
  const routingText = useTranslations('applications.routing');
  const states = useTranslations('states');
  const common = useTranslations('common');
  const t = useTranslations('vacancies.routingGroup');
  const query = useQuery(vacancyRoutingGroupQuery(vacancyId));
  const { data } = query;
  return (
    <section aria-labelledby={HEADING_ID}>
      <h2 id={HEADING_ID} className="mb-2 text-sm font-semibold">
        {t('title')}
      </h2>
      {data ? (
        <div className="flex flex-col gap-2">
          {!data.autoRouting && (
            <p className="text-muted-foreground text-sm">
              {settingsText('autoRoutingOff')}
            </p>
          )}
          {data.items.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {routingText('noVacancy')}
            </p>
          ) : (
            <ol className="flex flex-col gap-2">
              {data.items.map((row, index) => (
                <GroupRow
                  key={row.vacancyId}
                  row={row}
                  position={index + 1}
                  current={row.vacancyId === vacancyId}
                />
              ))}
            </ol>
          )}
        </div>
      ) : query.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm">
          <p>{states('errorTitle')}</p>
          <Button
            variant="outline"
            className="h-11"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {common('retry')}
          </Button>
        </div>
      ) : (
        <div aria-hidden="true" className="flex flex-col gap-2">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-20" />
          ))}
        </div>
      )}
    </section>
  );
}
