'use client';

import { useQuery } from '@tanstack/react-query';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import { PRIVATE_NOTE_MAX_PER_AUTHOR } from '@/lib/comment-options';
import { privateNotesQuery } from '@/lib/queries/candidate-private-notes';
import type { PrivateNoteDto } from '@/lib/schemas/private-note';
import { NoteRowsSkeleton } from './candidate-block-skeletons';
import { PrivateNoteForm } from './private-note-form';
import type { useCandidateCardAccess } from './use-candidate-card-access';
import { usePrivateNoteEditor } from './use-private-note-editor';

const DeletePrivateNoteDialog = lazy(
  () => import('./delete-private-note-dialog'),
);

type Access = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled'
>;

export default function CandidatePrivateNotes({
  candidateId,
  access,
}: {
  candidateId: string;
  access: Access;
}) {
  const t = useTranslations('candidates.notes');
  const headingId = useId();
  const closed = access.state.kind === 'unavailable';
  const notes = useQuery({
    ...privateNotesQuery(candidateId),
    enabled: access.enabled,
    subscribed: !closed,
  });
  const section = useRef<HTMLElement>(null);
  const focusNext = useRef<string | null>(null);
  const [deleting, setDeleting] = useState<PrivateNoteDto | null>(null);
  const editor = usePrivateNoteEditor(candidateId, access.enabled, (noteId) => {
    focusNext.current = noteId
      ? `[data-note="${noteId}"] [data-slot="row-actions-trigger"]`
      : '[data-note-add]';
  });
  useLayoutEffect(() => {
    const wanted = focusNext.current;
    if (!wanted || !section.current) return;
    focusNext.current = null;
    (
      section.current.querySelector<HTMLElement>(wanted) ??
      section.current.querySelector<HTMLElement>('[data-notes-title]')
    )?.focus();
  });
  if (closed) return null;

  const data = access.state.kind === 'readable' ? notes.data : undefined;
  const { draft } = editor;
  const listed = data?.items ?? [];
  const edited = draft?.note;
  const items =
    edited && !listed.some((item) => item.id === edited.id)
      ? [edited, ...listed]
      : listed;
  const full = listed.length >= PRIVATE_NOTE_MAX_PER_AUTHOR;
  const adding = draft !== null && draft.note === null;

  const form = draft && (
    <PrivateNoteForm
      value={draft.value}
      problem={draft.problem}
      saving={editor.saving}
      limit={PRIVATE_NOTE_MAX_PER_AUTHOR}
      takeFocus={editor.takeFocus}
      onChange={editor.change}
      onSave={editor.save}
      onCancel={editor.close}
    />
  );
  const add = (
    <Button
      type="button"
      variant="outline"
      className="min-h-11"
      data-note-add=""
      onClick={() => {
        if (access.enabled()) editor.open(null);
      }}
    >
      {t('add')}
    </Button>
  );

  return (
    <section
      ref={section}
      aria-labelledby={headingId}
      data-testid="private-notes"
      className="border-input bg-muted min-w-0 space-y-3 rounded-xl border border-dashed p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2
            id={headingId}
            tabIndex={-1}
            data-notes-title=""
            className="text-foreground flex items-center gap-2 text-lg font-semibold"
          >
            <Lock aria-hidden="true" className="size-4 shrink-0" />
            {t('title')}
          </h2>
          <p className="text-muted-foreground-strong text-sm">{t('onlyYou')}</p>
        </div>
        {data && !adding && (
          <DisabledReason
            disabled={full || editor.unsaved}
            reason={
              full
                ? t('limit', { max: PRIVATE_NOTE_MAX_PER_AUTHOR })
                : t('unsaved')
            }
          >
            {add}
          </DisabledReason>
        )}
      </div>
      {!data && notes.isError && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-error-text text-sm">{t('loadError')}</p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            aria-disabled={notes.isFetching || undefined}
            onClick={() => {
              if (access.enabled()) void notes.refetch();
            }}
          >
            {t('retry')}
          </Button>
        </div>
      )}
      {!data && !notes.isError && (
        <>
          <p role="status" className="sr-only">
            {t('loading')}
          </p>
          <NoteRowsSkeleton />
        </>
      )}
      {adding && form}
      {data && items.length === 0 && !adding && (
        <p className="text-muted-foreground-strong text-sm">{t('empty')}</p>
      )}
      {data && items.length > 0 && (
        <ul className="divide-border divide-y">
          {items.map((note) => (
            <li key={note.id} data-note={note.id} className="min-w-0 py-2">
              <div className="flex items-center justify-between gap-2">
                <time
                  dateTime={note.createdAt}
                  className="text-muted-foreground-strong text-xs"
                >
                  {t('time', { at: new Date(note.createdAt) })}
                </time>
                {draft?.note?.id !== note.id && (
                  <RowActionsMenu
                    label={t('menu')}
                    actions={[
                      {
                        id: 'edit',
                        label: t('edit'),
                        icon: Pencil,
                        ...(editor.unsaved && {
                          disabledReason: t('unsaved'),
                        }),
                        onSelect: () => editor.open(note),
                      },
                      {
                        id: 'delete',
                        label: t('delete'),
                        icon: Trash2,
                        destructive: true,
                        onSelect: () => setDeleting(note),
                      },
                    ]}
                  />
                )}
              </div>
              {draft?.note?.id === note.id ? (
                form
              ) : (
                <p className="text-foreground text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {note.body}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <LazyDialog
          open
          failedMessage={t('loadError')}
          onFailed={() => setDeleting(null)}
        >
          <DeletePrivateNoteDialog
            candidateId={candidateId}
            note={deleting}
            onClose={() => setDeleting(null)}
            onDeleted={() => {
              focusNext.current = '[data-notes-title]';
              setDeleting(null);
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const target =
                section.current?.querySelector<HTMLElement>(
                  `[data-note="${deleting.id}"] [data-slot="row-actions-trigger"]`,
                ) ??
                section.current?.querySelector<HTMLElement>(
                  '[data-notes-title]',
                );
              target?.focus();
            }}
          />
        </LazyDialog>
      )}
    </section>
  );
}
