'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { oldestFirst } from '@/lib/comment-view';
import { commentsQuery } from '@/lib/queries/candidate-comments';
import { queryKeys } from '@/lib/query-keys';
import { normalizeReason } from '@/lib/reason-text';
import type { Me } from '@/lib/schemas/me';
import { CommentRowsSkeleton } from './candidate-block-skeletons';
import { CommentComposer } from './candidate-comment-composer';
import { CommentItem } from './candidate-comment-item';
import type { useCandidateCardAccess } from './use-candidate-card-access';
import type { CommentEntry } from './use-send-comment';

type Access = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled'
>;

export function CommentThread({
  candidateId,
  applicationId,
  canWrite,
  access,
  entry,
  onChange,
  onSend,
  onLost,
  frame,
}: {
  candidateId: string;
  applicationId: string;
  canWrite: boolean;
  access: Access;
  entry: CommentEntry;
  onChange: (draft: string) => void;
  onSend: () => void;
  onLost: () => void;
  frame: (children: ReactNode) => ReactNode;
}) {
  const t = useTranslations('candidates.comments');
  const client = useQueryClient();
  const comments = useInfiniteQuery({
    ...commentsQuery(applicationId),
    enabled: access.enabled,
  });
  const me = client.getQueryData<Me>(queryKeys.me());
  const list = useRef<HTMLOListElement>(null);
  const anchor = useRef<{ id: string; top: number; pages: number } | null>(
    null,
  );
  const items = oldestFirst(comments.data?.pages ?? []);
  const lost =
    comments.error instanceof ApiError && comments.error.status === 404;
  const lostRef = useRef(onLost);
  const oldest = items[0]?.id;
  const pageCount = comments.data?.pages.length ?? 0;
  const loadingOlder = comments.isFetchingNextPage;

  useLayoutEffect(() => {
    lostRef.current = onLost;
  });
  useEffect(() => {
    if (!lost) return;
    lostRef.current();
    void client.invalidateQueries({
      queryKey: queryKeys.candidate(candidateId),
      exact: true,
    });
  }, [lost, client, candidateId]);
  useLayoutEffect(() => {
    const held = anchor.current;
    if (!held || loadingOlder) return;
    anchor.current = null;
    if (pageCount <= held.pages || held.id === oldest) return;
    const row = list.current?.querySelector(`[data-comment="${held.id}"]`);
    const moved = row ? row.getBoundingClientRect().top - held.top : 0;
    if (moved) window.scrollBy(0, moved);
    list.current?.querySelector('li')?.focus({ preventScroll: true });
  }, [oldest, pageCount, loadingOlder]);

  const stored =
    entry.pending !== null &&
    items.some(
      (item) =>
        item.author.userId === me?.user.id &&
        item.createdAt > entry.pending!.after &&
        item.body === normalizeReason(entry.pending!.body),
    );

  if (lost) return null;
  const readable = access.state.kind === 'readable';
  const data = readable ? comments.data : undefined;

  const loadOlder = () => {
    if (!access.enabled() || comments.isFetchingNextPage) return;
    const first = list.current?.querySelector('li');
    if (first && oldest)
      anchor.current = {
        id: oldest,
        top: first.getBoundingClientRect().top,
        pages: pageCount,
      };
    void comments.fetchNextPage();
  };

  if (!data)
    return frame(
      comments.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-error-text text-sm">{t('loadError')}</p>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            aria-disabled={comments.isFetching || undefined}
            onClick={() => {
              if (access.enabled()) void comments.refetch();
            }}
          >
            {t('retry')}
          </Button>
        </div>
      ) : (
        <>
          <p role="status" className="sr-only">
            {t('loading')}
          </p>
          <CommentRowsSkeleton />
        </>
      ),
    );

  return frame(
    <>
      {comments.isFetchNextPageError && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-error-text text-sm">{t('loadError')}</p>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            onClick={loadOlder}
          >
            {t('retry')}
          </Button>
        </div>
      )}
      {comments.hasNextPage && !comments.isFetchNextPageError && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          aria-disabled={comments.isFetchingNextPage || undefined}
          aria-busy={comments.isFetchingNextPage || undefined}
          onClick={loadOlder}
        >
          {comments.isFetchingNextPage && (
            <LoaderCircle
              aria-hidden="true"
              className="animate-[spin_600ms_linear_infinite]"
            />
          )}
          {t('loadMore')}
        </Button>
      )}
      {items.length === 0 && !entry.pending && (
        <p className="text-muted-foreground text-sm">{t('empty')}</p>
      )}
      <ol ref={list} className="space-y-1">
        {items.map((item) => (
          <CommentItem
            key={item.id}
            id={item.id}
            author={item.author.fullName}
            authorRole={item.author.role}
            inactive={!item.author.active}
            at={item.createdAt}
            edited={item.edited}
            body={item.body}
            mentions={item.mentions}
          />
        ))}
        {entry.pending && !stored && (
          <CommentItem
            id="pending"
            author={me?.user.fullName ?? ''}
            authorRole={null}
            inactive={false}
            at={entry.pending.at}
            edited={false}
            body={entry.pending.body}
            mentions={[]}
            pending
          />
        )}
      </ol>
      {canWrite && (
        <CommentComposer
          draft={entry.draft}
          problem={entry.problem}
          sending={entry.pending !== null}
          closedNotice={data.pages[0]?.closedNotice ?? false}
          onChange={onChange}
          onSend={onSend}
        />
      )}
    </>,
  );
}
