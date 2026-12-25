'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import type { RowAction } from '@/components/ui/row-actions-menu';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import { ApiError } from '@/lib/api-client';
import { oldestFirst } from '@/lib/comment-view';
import { commentsQuery } from '@/lib/queries/candidate-comments';
import { queryKeys } from '@/lib/query-keys';
import { presentMentions, uniqueMentions } from '@/lib/mention-text';
import type { MentionPick } from '@/lib/mention-text';
import { normalizeReason } from '@/lib/reason-text';
import type { CommentDto } from '@/lib/schemas/comment';
import type { Me } from '@/lib/schemas/me';
import { CommentRowsSkeleton } from './candidate-block-skeletons';
import { CommentComposer } from './candidate-comment-composer';
import { CommentEditForm } from './candidate-comment-edit-form';
import { CommentItem } from './candidate-comment-item';
import type { useCandidateCardAccess } from './use-candidate-card-access';
import { isDirty, type useCommentEditor } from './use-comment-editor';
import type { CommentEntry } from './use-send-comment';

const DeleteCommentDialog = lazy(() => import('./delete-comment-dialog'));

const trigger = (id: string) =>
  `[data-comment="${id}"] [data-slot="row-actions-trigger"]`;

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
  editor,
  frame,
}: {
  candidateId: string;
  applicationId: string;
  canWrite: boolean;
  access: Access;
  entry: CommentEntry;
  onChange: (draft: string, picks: readonly MentionPick[]) => void;
  onSend: () => void;
  onLost: () => void;
  editor: ReturnType<typeof useCommentEditor>;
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
  const [deleting, setDeleting] = useState<CommentDto | null>(null);
  const focusNext = useRef<string | null>(null);
  const draft = editor.draft(applicationId);
  const listed = oldestFirst(comments.data?.pages ?? []);
  const edited = draft?.comment;
  const items =
    edited && comments.data && !listed.some((item) => item.id === edited.id)
      ? [edited, ...listed]
      : listed;
  const deletedElsewhere =
    draft !== null &&
    !draft.saving &&
    listed.some((item) => item.id === draft.comment.id && item.deleted);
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

  const recheck = useCallback(() => {
    void client.invalidateQueries({
      queryKey: queryKeys.comments(applicationId),
    });
    void client.invalidateQueries({
      queryKey: queryKeys.candidate(candidateId),
      exact: true,
    });
  }, [client, applicationId, candidateId]);
  useEffect(() => {
    if (deletedElsewhere && draft)
      editor.removed(applicationId, draft.comment.id);
  });
  useLayoutEffect(() => {
    const wanted = focusNext.current;
    if (!wanted || !list.current) return;
    focusNext.current = null;
    (
      list.current.querySelector<HTMLElement>(trigger(wanted)) ??
      list.current.querySelector<HTMLElement>(`[data-comment="${wanted}"]`)
    )?.focus();
  });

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

  const source = { applicationId, onLost: recheck };
  const unsaved = draft !== null && isDirty(draft);
  const actionsOf = (item: CommentDto): RowAction[] => {
    const waiting = draft?.saving && draft.comment.id === item.id;
    const blocked = (unsaved && draft?.comment.id !== item.id) || waiting;
    const reason = waiting ? t('sending') : t('unsaved');
    return [
      ...(item.canEdit
        ? [
            {
              id: 'edit',
              label: t('edit'),
              icon: Pencil,
              ...(blocked && { disabledReason: reason }),
              onSelect: () => {
                if (access.enabled()) editor.open(applicationId, item);
              },
            },
          ]
        : []),
      ...(item.canDelete
        ? [
            {
              id: 'delete',
              label: t('delete'),
              icon: Trash2,
              destructive: true,
              ...(waiting && { disabledReason: reason }),
              onSelect: () => {
                if (access.enabled()) setDeleting(item);
              },
            },
          ]
        : []),
    ];
  };
  const finish = (commentId: string) => {
    focusNext.current = commentId;
  };
  const save = () => {
    const commentId = draft?.comment.id;
    if (commentId && editor.save(applicationId) !== 'kept') finish(commentId);
  };
  const cancel = () => {
    if (!draft) return;
    finish(draft.comment.id);
    editor.close(applicationId);
  };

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
        {items.map((item) => {
          const editing = draft?.comment.id === item.id ? draft : null;
          const saving = editing?.saving === true;
          return (
            <CommentItem
              key={item.id}
              id={item.id}
              author={item.author.fullName}
              authorRole={item.author.role}
              inactive={!item.author.active}
              at={item.createdAt}
              edited={item.edited}
              body={saving ? editing.value : item.body}
              mentions={
                saving
                  ? uniqueMentions(
                      presentMentions(editing.value, editing.picks),
                    )
                  : item.mentions
              }
              pending={saving}
              actions={editing && !saving ? [] : actionsOf(item)}
              notice={
                editor.gone(applicationId) === item.id && item.deleted
                  ? t('conflict')
                  : undefined
              }
              editor={
                editing &&
                !saving &&
                !item.deleted && (
                  <CommentEditForm
                    source={source}
                    value={editing.value}
                    picks={editing.picks}
                    problem={editing.problem}
                    takeFocus={() => editor.takeFocus(applicationId)}
                    onChange={(value, picks) =>
                      editor.change(applicationId, value, picks)
                    }
                    onSave={save}
                    onCancel={cancel}
                  />
                )
              }
            />
          );
        })}
        {entry.pending && !stored && (
          <CommentItem
            id="pending"
            author={me?.user.fullName ?? ''}
            authorRole={null}
            inactive={false}
            at={entry.pending.at}
            edited={false}
            body={entry.pending.body}
            mentions={entry.pending.mentions}
            pending
          />
        )}
      </ol>
      {canWrite && (
        <CommentComposer
          source={source}
          picks={entry.picks}
          draft={entry.draft}
          problem={entry.problem}
          sending={entry.pending !== null}
          closedNotice={data.pages[0]?.closedNotice ?? false}
          onChange={onChange}
          onSend={onSend}
        />
      )}
      {deleting && (
        <LazyDialog
          open
          failedMessage={t('loadError')}
          onFailed={() => setDeleting(null)}
        >
          <DeleteCommentDialog
            candidateId={candidateId}
            applicationId={applicationId}
            comment={deleting}
            onClose={() => setDeleting(null)}
            onDeleted={() => {
              setDeleting(null);
              if (draft?.comment.id === deleting.id)
                editor.close(applicationId);
            }}
            onLost={() => {
              setDeleting(null);
              recheck();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (
                list.current?.querySelector<HTMLElement>(
                  trigger(deleting.id),
                ) ??
                list.current?.querySelector<HTMLElement>(
                  `[data-comment="${deleting.id}"]`,
                )
              )?.focus();
            }}
          />
        </LazyDialog>
      )}
    </>,
  );
}
