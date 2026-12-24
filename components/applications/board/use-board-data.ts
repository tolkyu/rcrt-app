'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { denialOf } from '@/lib/access-denial';
import { appendColumnPage, type BoardFilters } from '@/lib/application-board';
import {
  boardQuery,
  noteOpenedPage,
  requestBoardColumn,
} from '@/lib/queries/application-board';
import { queryKeys } from '@/lib/query-keys';
import type {
  ApplicationBoard,
  BoardColumn,
  BoardStage,
} from '@/lib/schemas/application-board';
import type { PageState } from './board-column';

export interface LoadedMore {
  readonly stage: BoardStage;
  readonly count: number;
  readonly firstId: string | null;
}

type Pages = Partial<Record<BoardStage, PageState>>;

export function useBoardData(
  filters: BoardFilters,
  onLoaded: (loaded: LoadedMore) => void,
  closed: boolean,
  onDenied: (error: unknown) => boolean,
) {
  const client = useQueryClient();
  const query = useQuery({
    ...boardQuery(client, filters),
    enabled: !closed,
    subscribed: !closed,
  });
  const scope = JSON.stringify(queryKeys.applicationBoard(filters));
  const [state, setState] = useState<{ scope: string; pages: Pages }>({
    scope,
    pages: {},
  });
  const pages = state.scope === scope ? state.pages : {};
  const inflight = useRef(new Set<string>());

  const loadMore = useCallback(
    (stage: BoardStage) => {
      const flight = `${scope}:${stage}`;
      if (inflight.current.has(flight)) return;
      const key = queryKeys.applicationBoard(filters);
      const column = client
        .getQueryData<ApplicationBoard>(key)
        ?.columns.find((item) => item.stage === stage);
      const cursor = column?.nextCursor;
      if (!column || !cursor) return;
      inflight.current.add(flight);
      const mark = (page: PageState) =>
        setState((current) => ({
          scope,
          pages: {
            ...(current.scope === scope ? current.pages : {}),
            [stage]: page,
          },
        }));
      mark('loading');
      const merge = async (page: BoardColumn) => {
        if (denialOf(client.getQueryState(key)?.error)) {
          mark('idle');
          return;
        }
        noteOpenedPage(client, filters, stage);
        const refetching =
          client.isFetching({ queryKey: key, exact: true }) > 0;
        if (refetching)
          await client.cancelQueries({ queryKey: key, exact: true });
        const before = client.getQueryData<ApplicationBoard>(key);
        const current = before?.columns.find((item) => item.stage === stage);
        const applied = current?.nextCursor === cursor;
        if (applied)
          client.setQueryData<ApplicationBoard>(key, (board) =>
            board ? appendColumnPage(board, stage, cursor, page) : board,
          );
        if (refetching || !applied)
          client
            .invalidateQueries({ queryKey: key, exact: true })
            .catch(() => undefined);
        mark('idle');
        if (!applied) return;
        const known = new Set(current.items.map((item) => item.id));
        const fresh = page.items.filter((item) => !known.has(item.id));
        onLoaded({ stage, count: fresh.length, firstId: fresh[0]?.id ?? null });
      };
      requestBoardColumn(filters, stage, cursor)
        .then(merge)
        .catch((error: unknown) => {
          if (!onDenied(error)) mark('error');
        })
        .finally(() => {
          inflight.current.delete(flight);
        });
    },
    [client, filters, onDenied, onLoaded, scope],
  );

  return { query, pages, loadMore };
}
