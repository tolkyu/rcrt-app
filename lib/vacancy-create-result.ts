import type { QueryClient } from '@tanstack/react-query';
export { createAttemptKeys } from '@/lib/attempt-keys';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import {
  adoptVacancyDetail,
  type VacancyAccessWatch,
} from '@/lib/vacancy-detail-cache';

export async function applyCreatedVacancy(
  queryClient: QueryClient,
  created: VacancyDetail,
  stillAllowed: VacancyAccessWatch,
) {
  await adoptVacancyDetail(queryClient, created, stillAllowed);
  queryClient
    .invalidateQueries({ queryKey: queryKeys.vacanciesAll() })
    .catch(() => undefined);
  queryClient
    .invalidateQueries({ queryKey: queryKeys.positionsAll() })
    .catch(() => undefined);
}
