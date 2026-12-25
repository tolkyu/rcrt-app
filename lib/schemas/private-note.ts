import { z } from 'zod';
import {
  PRIVATE_NOTE_BODY_MAX,
  PRIVATE_NOTE_MAX_PER_AUTHOR,
} from '../comment-options';
import { multilineReason } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

const body = multilineReason(PRIVATE_NOTE_BODY_MAX);

export const createPrivateNoteSchema = z.object({ body }).strict();
export type CreatePrivateNoteInput = z.output<typeof createPrivateNoteSchema>;

export const updatePrivateNoteSchema = z
  .object({ expectedVersion, body })
  .strict();
export type UpdatePrivateNoteInput = z.output<typeof updatePrivateNoteSchema>;

export const privateNoteIdParamsSchema = z.object({ noteId: uuid }).strict();

export const privateNoteSchema = z
  .object({
    id: z.uuid(),
    body: z.string(),
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .strict();
export type PrivateNoteDto = z.output<typeof privateNoteSchema>;

export const privateNoteListSchema = z
  .object({
    items: z.array(privateNoteSchema).max(PRIVATE_NOTE_MAX_PER_AUTHOR),
  })
  .strict();
export type PrivateNoteList = z.output<typeof privateNoteListSchema>;
