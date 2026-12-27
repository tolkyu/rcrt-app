'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import { COMMENT_ERRORS, PRIVATE_NOTE_BODY_MAX } from '@/lib/comment-options';
import { textProblem } from '@/lib/comment-view';
import { refusedTexts } from '@/lib/reason-refusals';
import { normalizeReason } from '@/lib/reason-text';
import {
  patchPrivateNote,
  postPrivateNote,
  privateNotesQuery,
} from '@/lib/queries/candidate-private-notes';
import type { PrivateNoteDto } from '@/lib/schemas/private-note';
import type { NoteProblem } from './private-note-form';

export interface NoteDraft {
  readonly note: PrivateNoteDto | null;
  readonly value: string;
  readonly problem: NoteProblem | null;
}

export function usePrivateNoteEditor(
  candidateId: string,
  enabled: () => boolean,
  onDone: (noteId: string | null) => void,
) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const session = useRef(0);
  const attempts = useRef(createAttemptKeys());
  const focusOnOpen = useRef(false);
  const options = privateNotesQuery(candidateId);
  const unsaved =
    draft !== null &&
    (saving ||
      normalizeReason(draft.value) !== normalizeReason(draft.note?.body ?? ''));

  const open = (note: PrivateNoteDto | null) => {
    if (unsaved) return;
    focusOnOpen.current = true;
    session.current += 1;
    lock.current = false;
    attempts.current.reset();
    setSaving(false);
    setDraft({ note, value: note?.body ?? '', problem: null });
  };
  const close = () => {
    const noteId = draft?.note?.id ?? null;
    session.current += 1;
    lock.current = false;
    setSaving(false);
    setDraft(null);
    onDone(noteId);
  };

  const store = (stored: PrivateNoteDto) =>
    client.setQueryData(
      options.queryKey,
      (data) =>
        data && {
          items: data.items.some((item) => item.id === stored.id)
            ? data.items.map((item) => (item.id === stored.id ? stored : item))
            : [stored, ...data.items],
        },
    );

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: ({
      note,
      value,
      key,
    }: {
      note: PrivateNoteDto | null;
      value: string;
      key: string;
      session: number;
    }) =>
      note
        ? patchPrivateNote(note.id, value, note.version)
        : postPrivateNote(candidateId, value, key),
    onSuccess: (stored, sent) => {
      store(stored);
      void client.invalidateQueries({ queryKey: options.queryKey });
      if (sent.session !== session.current) return;
      lock.current = false;
      setSaving(false);
      setDraft(null);
      onDone(sent.note?.id ?? null);
    },
    onError: async (error, sent) => {
      const code = error instanceof ApiError ? error.code : null;
      const stale = code === 'STALE_STATE';
      const limit = code === COMMENT_ERRORS.noteLimit;
      let fresh: PrivateNoteDto | undefined;
      try {
        const list = await client.fetchQuery({ ...options, staleTime: 0 });
        fresh = list.items.find((item) => item.id === sent.note?.id);
      } catch {
        fresh = undefined;
      }
      if (sent.session !== session.current) return;
      lock.current = false;
      setSaving(false);
      if (stale && sent.note && fresh?.body === normalizeReason(sent.value)) {
        setDraft(null);
        onDone(sent.note.id);
        return;
      }
      if (stale && !sent.note) attempts.current.reset();
      const chars =
        refusedTexts(error, { body: sent.value }).body !== undefined;
      setDraft(
        (current) =>
          current && {
            ...current,
            problem:
              stale && sent.note
                ? 'conflict'
                : limit
                  ? 'limit'
                  : chars
                    ? 'chars'
                    : 'failed',
          },
      );
    },
  });

  return {
    draft,
    saving,
    unsaved,
    takeFocus: () => {
      const wanted = focusOnOpen.current;
      focusOnOpen.current = false;
      return wanted;
    },
    open,
    close,
    change: (value: string) => {
      if (lock.current) return;
      setDraft(
        (current) =>
          current && {
            ...current,
            value,
            problem: current.problem === 'conflict' ? 'conflict' : null,
          },
      );
    },
    save: () => {
      if (lock.current || !draft || !enabled()) return;
      const problem = textProblem(draft.value, PRIVATE_NOTE_BODY_MAX);
      if (problem) {
        setDraft({ ...draft, problem });
        return;
      }
      if (draft.note && normalizeReason(draft.value) === draft.note.body) {
        close();
        return;
      }
      lock.current = true;
      setSaving(true);
      setDraft({ ...draft, problem: null });
      mutation.mutate({
        note: draft.note,
        value: draft.value,
        key: attempts.current.keyFor(draft.value),
        session: session.current,
      });
    },
  };
}
