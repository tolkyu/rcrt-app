import { hashKey, queryOptions, type QueryClient } from '@tanstack/react-query';
import { denialOf } from '@/lib/access-denial';
import { apiRequest } from '@/lib/api-client';
import {
  appendItems,
  boardApiSearch,
  type BoardFilters,
} from '@/lib/application-board';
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

const openedPages = new WeakMap<QueryClient, Map<string, number>>();
const pageKey = (filters: BoardFilters, stage: BoardStage) =>
  hashKey([queryKeys.applicationBoard(filters), stage]);

const pagesOf = (client: QueryClient) => {
  const known = openedPages.get(client);
  if (known) return known;
  const created = new Map<string, number>();
  openedPages.set(client, created);
  return created;
};

export function noteOpenedPage(
  client: QueryClient,
  filters: BoardFilters,
  stage: BoardStage,
) {
  const pages = pagesOf(client);
  const key = pageKey(filters, stage);
  pages.set(key, (pages.get(key) ?? 0) + 1);
}

async function restoreOpenedPages(
  client: QueryClient,
  filters: BoardFilters,
  fresh: ApplicationBoard,
  signal: AbortSignal,
): Promise<ApplicationBoard> {
  const pages = pagesOf(client);
  if (!client.getQueryData(queryKeys.applicationBoard(filters))) {
    for (const column of fresh.columns)
      pages.delete(pageKey(filters, column.stage));
    return fresh;
  }
  const columns = await Promise.all(
    fresh.columns.map(async (column) => {
      const opened = Math.min(
        pages.get(pageKey(filters, column.stage)) ?? 0,
        MAX_RESTORED_PAGES,
      );
      let current = column;
      for (
        let page = 0;
        page < opened && current.nextCursor !== null;
        page += 1
      ) {
        let next: BoardColumn;
        try {
          next = await requestBoardColumn(
            filters,
            column.stage,
            current.nextCursor,
            signal,
          );
        } catch (error) {
          if (signal.aborted || denialOf(error)) throw error;
          break;
        }
        current = appendItems(current, next);
      }
      return current;
    }),
  );
  return { columns };
}

export const boardQuery = (client: QueryClient, filters: BoardFilters) =>
  queryOptions({
    queryKey: queryKeys.applicationBoard(filters),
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
      return restoreOpenedPages(client, filters, fresh, signal);
    },
  });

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
