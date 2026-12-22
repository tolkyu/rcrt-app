import type {
  InvalidateQueryFilters,
  QueryClient,
} from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

/** Every cache that shows an application's stage, counters or history; shared by the close and pipeline dialogs. */
export function refreshApplicationCaches(
  queryClient: QueryClient,
  candidateId: string,
  vacancyId: string,
) {
  const targets: InvalidateQueryFilters[] = [
    { queryKey: queryKeys.candidate(candidateId) },
    { queryKey: queryKeys.candidatesAll() },
    { queryKey: queryKeys.applicationsAll() },
    { queryKey: queryKeys.vacancyApplicationsAll(vacancyId) },
    { queryKey: queryKeys.vacancyPoolAll(vacancyId) },
    { queryKey: queryKeys.vacancyHistory(vacancyId) },
    { queryKey: queryKeys.vacancy(vacancyId), exact: true },
    { queryKey: queryKeys.vacanciesAll() },
    { queryKey: queryKeys.dashboardKpi() },
    { queryKey: queryKeys.globalSearchAll() },
  ];
  for (const target of targets)
    queryClient.invalidateQueries(target).catch(() => undefined);
}
