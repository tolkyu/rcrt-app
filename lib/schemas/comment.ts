import { z } from 'zod';
import { BUILTIN_ROLE_CODES } from '../../server/authz/types';
import {
  COMMENT_BODY_MAX,
  COMMENT_PAGE_SIZE,
  MENTIONABLE_MAX,
  MENTION_QUERY_MAX,
} from '../comment-options';
import { multilineReason } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

const body = multilineReason(COMMENT_BODY_MAX);
const mentionIds = z
  .array(uuid)
  .max(100)
  .overwrite((ids) => [...new Set(ids)])
  .optional();
const version = z.number().int().positive();
const role = z.enum(BUILTIN_ROLE_CODES);

export const createCommentSchema = z.object({ body, mentionIds }).strict();
export type CreateCommentInput = z.output<typeof createCommentSchema>;

export const updateCommentSchema = z
  .object({ expectedVersion, body, mentionIds })
  .strict();
export type UpdateCommentInput = z.output<typeof updateCommentSchema>;

export const deleteVersionSchema = z
  .object({ expectedVersion: z.coerce.number().int().positive() })
  .strict();

export const commentPageQuerySchema = z
  .object({ cursor: z.string().min(1).max(512).optional() })
  .strict();

export const mentionableQuerySchema = z
  .object({ q: z.string().trim().max(MENTION_QUERY_MAX).optional() })
  .strict();

export const commentIdParamsSchema = z.object({ commentId: uuid }).strict();

const person = z.object({ userId: z.uuid(), fullName: z.string() }).strict();

export const commentSchema = z
  .object({
    id: z.uuid(),
    author: person.extend({ role: role.nullable(), active: z.boolean() }),
    createdAt: z.iso.datetime(),
    body: z.string().nullable(),
    deleted: z.boolean(),
    edited: z.boolean(),
    mentions: z.array(person),
    canEdit: z.boolean(),
    canDelete: z.boolean(),
    version: version.optional(),
  })
  .strict();
export type CommentDto = z.output<typeof commentSchema>;

export const commentPageSchema = z
  .object({
    items: z.array(commentSchema).max(COMMENT_PAGE_SIZE),
    nextCursor: z.string().nullable(),
    closedNotice: z.boolean(),
  })
  .strict();
export type CommentPage = z.output<typeof commentPageSchema>;

export const mentionableSchema = z
  .object({
    items: z.array(person.extend({ role })).max(MENTIONABLE_MAX),
  })
  .strict();
export type Mentionable = z.output<typeof mentionableSchema>;
