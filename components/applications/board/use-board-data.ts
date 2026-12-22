'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { appendColumnPage, type BoardFilters } from '@/lib/application-board';
import {
  boardQuery,
  requestBoardColumn,
} from '@/lib/queries/application-board';
import { queryKeys } from '@/lib/query-keys';
import type {
  ApplicationBoard,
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
) {
  const client = useQueryClient();
  const query = useQuery(boardQuery(client, filters));
  const key = queryKeys.applicationBoard(filters);
  const scope = JSON.stringify(key);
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
      requestBoardColumn(filters, stage, cursor)
        .then((page) => {
          const known = new Set(column.items.map((item) => item.id));
          const fresh = page.items.filter((item) => !known.has(item.id));
          client.setQueryData<ApplicationBoard>(key, (board) =>
            board ? appendColumnPage(board, stage, cursor, page) : board,
          );
          mark('idle');
          onLoaded({
            stage,
            count: fresh.length,
            firstId: fresh[0]?.id ?? null,
          });
        })
        .catch(() => mark('error'))
        .finally(() => {
          inflight.current.delete(flight);
        });
    },
    [client, filters, key, onLoaded, scope],
  );

  return { query, pages, loadMore };
}
