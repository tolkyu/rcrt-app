import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBoardData } from '@/components/applications/board/use-board-data';
import { queryKeys } from '@/lib/query-keys';
import type { ApplicationBoard } from '@/lib/schemas/application-board';
import { boardOf, card, column, filters } from './fixtures';

const key = queryKeys.applicationBoard(filters);
const range = (from: number) =>
  Array.from({ length: 20 }, (_, index) => card(from + index, 'NEW'));
const first = boardOf(column('NEW', range(0), 'two'));
const second = column('NEW', range(20), null);

interface Call {
  readonly url: string;
  readonly reply: (body: unknown, status?: number) => void;
}
let calls: Call[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (url: string) =>
        new Promise<Response>((resolve) => {
          calls.push({
            url,
            reply: (body, status = 200) =>
              resolve(new Response(JSON.stringify(body), { status })),
          });
        }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function start() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(key, first);
  const onLoaded = vi.fn();
  const onDenied = vi.fn(() => false);
  const hook = renderHook(
    () => useBoardData(filters, onLoaded, false, onDenied),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    },
  );
  const size = () =>
    client.getQueryData<ApplicationBoard>(key)!.columns[0]!.items.length;
  return { client, hook, onLoaded, size };
}

const reply = async (index: number, body: unknown, status?: number) => {
  await waitFor(() => expect(calls.length).toBeGreaterThan(index));
  await act(async () => calls[index]!.reply(body, status));
};

describe('«Показати ще» [D138, UI-05]', () => {
  it('keeps the page and refetches when a refetch is in flight', async () => {
    const { client, hook, onLoaded, size } = start();
    act(() => hook.result.current.loadMore('NEW'));
    act(() => {
      client.refetchQueries({ queryKey: key }).catch(() => undefined);
    });
    await reply(0, second);
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));
    expect(size()).toBe(40);
    await reply(2, first);
    await reply(3, second);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(size()).toBe(40);
  });

  it('appends and announces nothing when the cursor changed', async () => {
    const { client, hook, onLoaded, size } = start();
    act(() => hook.result.current.loadMore('NEW'));
    act(() => {
      client.setQueryData(key, boardOf(column('NEW', range(0), 'other')));
    });
    await reply(0, second);
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(size()).toBe(20);
    expect(onLoaded).not.toHaveBeenCalled();
    expect(calls[1]!.url).not.toContain('cursor=');
  });

  it('does not erase a fresh denial', async () => {
    const { client, hook, onLoaded } = start();
    act(() => hook.result.current.loadMore('NEW'));
    act(() => {
      client.refetchQueries({ queryKey: key }).catch(() => undefined);
    });
    await reply(1, { code: 'NOT_FOUND' }, 404);
    await reply(0, second);
    await waitFor(() => expect(hook.result.current.pages.NEW).toBe('idle'));
    expect(client.getQueryState(key)?.status).toBe('error');
    expect(onLoaded).not.toHaveBeenCalled();
  });
});
