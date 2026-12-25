import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { notFound, unstable_rethrow } from 'next/navigation';
import type { ReactNode } from 'react';
import { queryKeys } from '@/lib/query-keys';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import { loadVacancyContent } from '../../_lib/vacancy-content';
import { loadRoutingGroup } from '../../_lib/vacancy-routing-group';
import { loadVacancy } from '../../_lib/vacancy';

export default async function VacancyCardLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ vacancyId: string }>;
}) {
  const { vacancyId } = await params;
  const logged = (message: string) => (error: unknown) => {
    unstable_rethrow(error);
    logger.error({ err: describeError(error) }, message);
    return undefined;
  };
  const [vacancy, content, routingGroup] = await Promise.all([
    loadVacancy(vacancyId),
    loadVacancyContent(vacancyId).catch(
      logged('vacancy card content read failed'),
    ),
    loadRoutingGroup(vacancyId).catch(
      logged('vacancy card routing group read failed'),
    ),
  ]);
  if (!vacancy) return children;
  if (content === null) notFound();
  const queryClient = getQueryClient();
  queryClient.setQueryData(queryKeys.vacancy(vacancy.id), vacancy);
  if (content)
    queryClient.setQueryData(queryKeys.vacancyContent(vacancy.id), content);
  if (routingGroup)
    queryClient.setQueryData(
      queryKeys.vacancyRoutingGroup(vacancy.id),
      routingGroup,
    );
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'vacancy' && query.state.status === 'success',
      })}
    >
      {children}
    </HydrationBoundary>
  );
}
