import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { boardApiSearch, type BoardFilters } from '@/lib/application-board';
import { queryKeys } from '@/lib/query-keys';
import { VACANCY_SEARCH_MIN } from '@/lib/vacancy-filters';
import type {
  ApplicationBoard,
  BoardColumn,
  BoardStage,
} from '@/lib/schemas/application-board';
import { retryServerErrors } from './vacancy-detail';

const MAX_RESTORED_PAGES = 10;

export const requestBoardColumn = (
  filters: BoardFilters,
  stage: BoardStage,
  cursor: string,
  signal?: AbortSignal,
): Promise<BoardColumn> =>
  apiRequest(
    `/applications/board/${stage}?${boardApiSearch(filters, cursor)}`,
    {
      schema: async () =>
        (await import('@/lib/schemas/application-board')).boardColumnSchema,
      ...(signal ? { signal } : {}),
      background: true,
    },
  );

/** A refetch keeps the pages a user already opened, so «Показати ще» is not undone by a refresh. */
async function restoreOpenedPages(
  filters: BoardFilters,
  fresh: ApplicationBoard,
  previous: ApplicationBoard | undefined,
  signal: AbortSignal,
): Promise<ApplicationBoard> {
  if (!previous) return fresh;
  const columns = await Promise.all(
    fresh.columns.map(async (column) => {
      const wanted =
        previous.columns.find((item) => item.stage === column.stage)?.items
          .length ?? 0;
      let current = column;
      for (
        let page = 0;
        page < MAX_RESTORED_PAGES &&
        current.nextCursor !== null &&
        current.items.length < wanted;
        page += 1
      ) {
        const next = await requestBoardColumn(
          filters,
          column.stage,
          current.nextCursor,
          signal,
        );
        const known = new Set(current.items.map((item) => item.id));
        current = {
          ...current,
          items: [
            ...current.items,
            ...next.items.filter((item) => !known.has(item.id)),
          ],
          nextCursor: next.nextCursor,
        };
      }
      return current;
    }),
  );
  return { columns };
}

export const boardQuery = (client: QueryClient, filters: BoardFilters) => {
  const queryKey = queryKeys.applicationBoard(filters);
  return queryOptions({
    queryKey,
    retry: retryServerErrors,
    queryFn: async ({ signal }) => {
      const fresh = await apiRequest(
        `/applications/board?${boardApiSearch(filters)}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/application-board'))
              .applicationBoardSchema,
          signal,
          background: true,
        },
      );
      return restoreOpenedPages(
        filters,
        fresh,
        client.getQueryData<ApplicationBoard>(queryKey),
        signal,
      );
    },
  });
};

export const applicationDetailQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.application(id),
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiRequest(`/applications/${encodeURIComponent(id)}`, {
        schema: async () =>
          (await import('@/lib/schemas/candidate-card'))
            .applicationDetailSchema,
        signal,
        background: true,
      }),
  });

export interface BoardVacancyOption {
  readonly id: string;
  readonly label: string;
}

export async function searchBoardVacancies(
  verticalId: string,
  query: string,
  signal: AbortSignal,
): Promise<readonly BoardVacancyOption[]> {
  const search = new URLSearchParams({ vertical: verticalId, limit: '25' });
  const q = query.trim();
  if (Array.from(q).length >= VACANCY_SEARCH_MIN) search.set('q', q);
  const page = await apiRequest(`/vacancies?${search}`, {
    schema: async () =>
      (await import('@/lib/schemas/vacancy')).vacancyPageSchema,
    signal,
    background: true,
  });
  return page.items.map((item) => ({
    id: item.id,
    label: `${item.number} · ${item.title}`,
  }));
}
