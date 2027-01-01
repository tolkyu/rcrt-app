'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SearchX } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { VacancyBonusSection } from '@/components/bonus/vacancy-bonus-section';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { BackLink } from '@/components/ui/back-link';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import type { BonusViewer } from '@/lib/bonus-access';
import { denialReloadStarted } from '@/lib/denial-log';
import { vacancyDetailQuery } from '@/lib/queries/vacancy-detail';
import type { CloneVerticals } from '@/lib/vacancy-clone-gate';
import { isVacancyClosed } from '@/lib/vacancy-closed';
import { useVacancyListHref } from '@/lib/vacancy-list-memory';
import { CloneSuggestionsSection } from './clone-suggestions-section';
import { LostClaimCardNotice } from './lost-claim-card-notice';
import { TeamSkeleton } from './team-skeleton';
import { useVacancyContentAccess } from './use-vacancy-content-access';
import { VacancyContentPanel } from './vacancy-content-panel';
import { RoutingGroupPanel } from './routing-group-panel';
import { VacancyOverview } from './vacancy-overview';

export function VacancyDetailView({
  id,
  canAuthorDrafts,
  cloneVerticals = [],
  applications,
  history,
  bonusViewer,
}: {
  id: string;
  canAuthorDrafts: boolean;
  cloneVerticals?: CloneVerticals;
  applications?: ReactNode;
  history?: ReactNode;
  bonusViewer?: BonusViewer;
}) {
  const t = useTranslations('vacancies');
  const router = useRouter();
  const listHref = useVacancyListHref();
  const queryClient = useQueryClient();
  const access = useVacancyContentAccess(id);
  const { state } = access;
  const denied = state.kind === 'unavailable' ? state.reason : null;
  const query = useQuery({
    ...vacancyDetailQuery(id),
    enabled: !denied && !isVacancyClosed(queryClient, id),
  });
  const vacancy = denied ? undefined : query.data;
  const missing =
    denied === 'notFound' ||
    (!vacancy && query.error instanceof ApiError && query.error.status === 404);
  return (
    <>
      <BackLink href={listHref} label={t('detail.back')} className="mb-2" />
      {vacancy && (
        <>
          <PageHeader title={vacancy.title} />
          <Card className="min-w-0">
            <VacancyOverview
              vacancy={vacancy}
              canAuthorDrafts={canAuthorDrafts}
              cloneVerticals={cloneVerticals}
              onClaimLost={() => {
                if (!denialReloadStarted(queryClient)) router.replace(listHref);
              }}
              suggestions={
                vacancy.cloneSource && (
                  <CloneSuggestionsSection vacancy={vacancy} />
                )
              }
              applications={applications}
              history={history}
              routingGroup={<RoutingGroupPanel vacancyId={vacancy.id} />}
              bonus={
                bonusViewer && (
                  <VacancyBonusSection vacancy={vacancy} viewer={bonusViewer} />
                )
              }
              content={
                <VacancyContentPanel
                  id={id}
                  state={state}
                  onRetry={() => {
                    access.revalidate().catch(() => undefined);
                  }}
                />
              }
            />
          </Card>
        </>
      )}
      {missing && (
        <Card>
          <EmptyState
            icon={SearchX}
            title={t('detail.notFoundTitle')}
            description={t('detail.notFoundDescription')}
          />
          <LostClaimCardNotice />
        </Card>
      )}
      {!vacancy && !denied && !missing && query.isError && (
        <Card>
          <SectionError
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </Card>
      )}
      {(denied === 'session' || (!denied && !vacancy && query.isPending)) && (
        <div role="status" className="skeleton-delayed">
          <span className="sr-only">{t('previewLoading')}</span>
          <Skeleton className="h-8 w-64" />
          <Card className="mt-6 flex min-w-0 flex-col gap-6 p-4 md:p-5">
            <Skeleton className="h-6 w-24" />
            <TeamSkeleton />
            <Skeleton className="h-64 w-full" />
          </Card>
        </div>
      )}
    </>
  );
}
