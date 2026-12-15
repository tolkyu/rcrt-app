'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { groupHistoryEvents } from '@/lib/history-groups';
import { FeedSkeleton } from './history-skeleton';

export interface HistoryFeedCopy {
  error: string;
  pageError: string;
  retry: string;
  reset: string;
  loadMore: string;
  loadingMore: string;
  empty: string;
  shown: (count: number) => string;
  month: (at: Date) => string;
  day: (at: Date) => string;
}

export interface HistoryFeedQuery<T> {
  data: { pages: readonly { items: readonly T[] }[] } | undefined;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  hasNextPage: boolean;
  refetch: () => unknown;
  fetchNextPage: () => unknown;
}

function FeedNotice({
  message,
  action,
  busy,
  onAction,
}: {
  message: string;
  action: string;
  busy: boolean;
  onAction: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 py-3"
    >
      <p className="text-muted-foreground text-sm">{message}</p>
      <Button
        variant="outline"
        className="h-11"
        disabled={busy}
        onClick={onAction}
      >
        {action}
      </Button>
    </div>
  );
}

export function HistoryFeed<T extends { id: string; occurredAt: string }>({
  query,
  readable,
  enabled,
  reset,
  copy,
  renderRow,
  header,
}: {
  query: HistoryFeedQuery<T>;
  readable: boolean;
  enabled: () => boolean;
  reset: () => unknown;
  copy: HistoryFeedCopy;
  renderRow: (event: T) => ReactNode;
  header: ReactNode;
}) {
  const data = readable ? query.data : undefined;
  const groups = useMemo(
    () => groupHistoryEvents(data?.pages.flatMap((page) => page.items) ?? []),
    [data],
  );
  const ids = useMemo(
    () =>
      groups.flatMap((month) =>
        month.days.flatMap((day) => day.events.map((event) => event.id)),
      ),
    [groups],
  );
  const root = useRef<HTMLDivElement>(null);
  const known = useRef<ReadonlySet<string> | null>(null);
  const fetching = query.isFetching;
  useEffect(() => {
    const before = known.current;
    if (!before || fetching) return;
    known.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const first = ids.find((id) => !before.has(id));
    if (first)
      root.current
        ?.querySelector<HTMLElement>(`[data-event-id="${first}"]`)
        ?.focus();
  }, [ids, fetching]);

  const shown = ids.length;
  const pageFailed = Boolean(data) && query.isFetchNextPageError;
  const refetchFailed =
    Boolean(data) && query.isError && !query.isFetchNextPageError;
  const invalidCursor =
    pageFailed &&
    query.error instanceof ApiError &&
    query.error.status === 400 &&
    query.error.fieldErrors.some((error) => error.path === 'query.cursor');
  const run = (action: () => unknown, fromStart = false) => {
    if (!enabled()) return;
    known.current = new Set(fromStart ? [] : ids);
    void action();
  };

  let body;
  if (!data) {
    body = query.isError ? (
      <FeedNotice
        message={copy.error}
        action={copy.retry}
        busy={query.isFetching}
        onAction={() => run(() => query.refetch(), true)}
      />
    ) : (
      <FeedSkeleton />
    );
  } else if (shown === 0) {
    body = <p className="text-muted-foreground py-6 text-sm">{copy.empty}</p>;
  } else {
    body = (
      <>
        {refetchFailed && (
          <FeedNotice
            message={copy.error}
            action={copy.retry}
            busy={query.isFetching}
            onAction={() => run(() => query.refetch())}
          />
        )}
        <div className="space-y-6">
          {groups.map((month) => (
            <section key={month.key} className="space-y-2">
              <h3 className="text-foreground text-base font-semibold first-letter:uppercase">
                {copy.month(new Date(month.at))}
              </h3>
              {month.days.map((day) => (
                <div
                  key={day.key}
                  className="[contain-intrinsic-size:auto_160px] [content-visibility:auto]"
                >
                  <h4 className="text-muted-foreground text-sm font-medium">
                    {copy.day(new Date(day.at))}
                  </h4>
                  <ul className="divide-border divide-y">
                    {day.events.map(renderRow)}
                  </ul>
                </div>
              ))}
            </section>
          ))}
        </div>
        {pageFailed && (
          <FeedNotice
            message={copy.pageError}
            action={invalidCursor ? copy.reset : copy.retry}
            busy={query.isFetching}
            onAction={() =>
              run(
                () => (invalidCursor ? reset() : query.fetchNextPage()),
                invalidCursor,
              )
            }
          />
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-muted-foreground text-sm">
            {copy.shown(shown)}
          </p>
          {query.hasNextPage && !pageFailed && (
            <Button
              variant="outline"
              className="h-11"
              disabled={query.isFetching}
              onClick={() => run(() => query.fetchNextPage())}
            >
              {query.isFetchingNextPage ? copy.loadingMore : copy.loadMore}
            </Button>
          )}
        </div>
      </>
    );
  }

  return (
    <div ref={root} className="min-w-0 space-y-4">
      {header}
      {body}
    </div>
  );
}
