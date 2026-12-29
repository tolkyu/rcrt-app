import type { QueryClient } from '@tanstack/react-query';
import {
  retrySessionLoss,
  vacancyDetailQuery,
} from '@/lib/queries/vacancy-detail';
import { queryKeys, routingGroupQueries } from '@/lib/query-keys';
import type { VacancyDetail } from '@/lib/schemas/vacancy';

export const refreshVacancy = (queryClient: QueryClient, id: string) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.vacanciesAll() }),
    queryClient.invalidateQueries({ queryKey: queryKeys.positionsAll() }),
    queryClient.invalidateQueries({ queryKey: queryKeys.vacancy(id) }),
    queryClient.invalidateQueries(routingGroupQueries),
    queryClient.invalidateQueries({ queryKey: queryKeys.vacancyBonusAll(id) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.bonusRequestsAll() }),
    queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() }),
  ]).then(
    () => undefined,
    () => undefined,
  );

export async function readCurrentVacancy(
  queryClient: QueryClient,
  id: string,
): Promise<VacancyDetail | null> {
  try {
    return await queryClient.fetchQuery({
      ...vacancyDetailQuery(id),
      staleTime: 0,
      retry: retrySessionLoss,
    });
  } catch {
    return null;
  }
}
