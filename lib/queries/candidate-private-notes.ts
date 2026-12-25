import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

const noteSchema = async () =>
  (await import('@/lib/schemas/private-note')).privateNoteSchema;

const notesPath = (candidateId: string) =>
  `/candidates/${encodeURIComponent(candidateId)}/private-notes`;

const notePath = (noteId: string) =>
  `/private-notes/${encodeURIComponent(noteId)}`;

export const privateNotesQuery = (candidateId: string) =>
  queryOptions({
    queryKey: queryKeys.privateNotes(candidateId),
    retry: retryServerErrors,
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) =>
      apiRequest(notesPath(candidateId), {
        schema: async () =>
          (await import('@/lib/schemas/private-note')).privateNoteListSchema,
        signal,
        background: true,
      }),
  });

export const postPrivateNote = (
  candidateId: string,
  body: string,
  key: string,
) =>
  apiRequest(notesPath(candidateId), {
    method: 'POST',
    body: { body },
    headers: { 'Idempotency-Key': key },
    schema: noteSchema,
  });

export const patchPrivateNote = (
  noteId: string,
  body: string,
  expectedVersion: number,
) =>
  apiRequest(notePath(noteId), {
    method: 'PATCH',
    body: { body, expectedVersion },
    schema: noteSchema,
  });

export const deletePrivateNote = (noteId: string, expectedVersion: number) =>
  apiRequest(`${notePath(noteId)}?expectedVersion=${expectedVersion}`, {
    method: 'DELETE',
    schema: noteSchema,
  });
