import type {
  InvalidateQueryFilters,
  QueryClient,
} from '@tanstack/react-query';
import { outdatedCards } from '@/lib/card-outdated';
import { cloneSuggestionQueries, queryKeys } from '@/lib/query-keys';

export function refreshApplicationCaches(
  queryClient: QueryClient,
  candidateId: string,
  ...vacancyIds: string[]
) {
  const targets: InvalidateQueryFilters[] = [
    { queryKey: queryKeys.candidate(candidateId) },
    { queryKey: queryKeys.candidatesAll() },
    ...[...new Set(vacancyIds)].flatMap((vacancyId) => [
      { queryKey: queryKeys.vacancyApplicationsAll(vacancyId) },
      { queryKey: queryKeys.vacancyPoolAll(vacancyId) },
      { queryKey: queryKeys.vacancyHistory(vacancyId) },
      { queryKey: queryKeys.vacancy(vacancyId), exact: true },
      { queryKey: queryKeys.vacancyBonusAll(vacancyId) },
    ]),
    cloneSuggestionQueries,
    { queryKey: queryKeys.vacanciesAll() },
    { queryKey: queryKeys.positionsAll() },
    { queryKey: queryKeys.dashboardKpi() },
    { queryKey: queryKeys.globalSearchAll() },
    { queryKey: queryKeys.applicationsAll() },
    { queryKey: queryKeys.applicationAll() },
    { queryKey: queryKeys.tasksMe() },
    { queryKey: queryKeys.bonusRequestsAll() },
    { queryKey: queryKeys.calendarAll() },
    { queryKey: queryKeys.cancellationTextsAll() },
  ];
  outdatedCards.add(candidateId);
  for (const target of targets)
    queryClient.invalidateQueries(target).catch(() => undefined);
}
