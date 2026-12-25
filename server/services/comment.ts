import { randomUUID } from 'node:crypto';
import { COMMENT_PAGE_SIZE } from '../../lib/comment-options';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type {
  CommentDto,
  CommentPage,
  CreateCommentInput,
  UpdateCommentInput,
} from '../../lib/schemas/comment';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { commentScopes } from '../authz/comment-scope';
import type { AuthContext } from '../authz/context';
import { primaryRole } from '../authz/mention';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { appendEvent, emitChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { lockCandidateRow } from '../repositories/application';
import {
  addCommentMentions,
  appendCommentRevision,
  bumpComment,
  commentById,
  commentRows,
  commentsOfApplication,
  findCommentApplication,
  findCommentApplicationId,
  insertComment,
  lockCommentApplication,
  removeCommentMentions,
  type CommentRow,
} from '../repositories/comment';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  openCommentCursor,
  sealCommentCursor,
} from '../security/candidate-cursor';
import { requestHash } from '../security/idempotency';
import {
  assertMentionable,
  assertMentionLimit,
  closedAt,
} from './comment-mentions';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

type CommentAction = 'added' | 'edited' | 'deleted';
type LockedTarget = NonNullable<
  Awaited<ReturnType<typeof lockCommentApplication>>
>;

const CHANGE_KINDS = {
  added: 'created',
  edited: 'updated',
  deleted: 'deleted',
} as const;

function toCommentDto(row: CommentRow, me: string): CommentDto {
  const own = row.authorId === me;
  const canEdit = !row.deleted && own;
  const canDelete = !row.deleted && (own || row.deleteAny);
  return {
    id: row.id,
    author: {
      userId: row.authorId,
      fullName: row.authorName,
      active: row.authorActive,
      role: primaryRole(row.authorRoles),
    },
    createdAt: row.createdAt.toISOString(),
    body: row.deleted ? null : row.body,
    deleted: row.deleted,
    edited: !row.deleted && (row.revisionNo ?? 1) > 1,
    mentions: row.deleted ? [] : row.mentions,
    canEdit,
    canDelete,
    ...(canEdit || canDelete ? { version: row.version } : {}),
  };
}

async function readComment(
  db: DbExecutor,
  auth: AuthContext,
  commentId: string,
): Promise<CommentRow> {
  const [row] = await commentRows(
    db,
    commentScopes(auth),
    commentById(commentId),
    { cursor: null, limit: 1 },
  );
  if (!row) throw new NotFoundError();
  return row;
}

async function lockTarget(
  tx: DbExecutor,
  auth: AuthContext,
  applicationId: string,
): Promise<LockedTarget> {
  const scopes = commentScopes(auth);
  const seen = await findCommentApplication(tx, scopes, applicationId);
  if (!seen) throw new NotFoundError();
  if (!(await lockCandidateRow(tx, seen.candidateId)))
    throw new NotFoundError();
  const locked = await lockCommentApplication(tx, scopes, applicationId);
  if (!locked) throw new NotFoundError();
  if (locked.candidateId !== seen.candidateId)
    throw new ConflictError('STALE_STATE');
  return locked;
}

async function recordChange(
  tx: DbExecutor,
  ctx: RequestContext,
  action: CommentAction,
  commentId: string,
  target: LockedTarget,
  now: Date,
  mentioned: readonly string[] = [],
): Promise<void> {
  const at: RequestContext = { ...ctx, clock: { now: () => now } };
  await appendEvent(tx, at, {
    type: `comment.${action}`,
    subjectType: 'comment',
    subjectId: commentId,
    verticalId: target.verticalId,
    vacancyId: target.vacancyId,
    candidateId: target.candidateId,
    applicationId: target.id,
    payload: {
      commentId,
      ...(mentioned.length ? { recipientUserIds: [...mentioned] } : {}),
    },
  });
  await writeAudit(tx, at, {
    action: `comment.${action}`,
    entityType: 'comment',
    entityId: commentId,
    candidateId: target.candidateId,
  });
  await emitChange(tx, at, {
    entityType: 'comment',
    entityId: target.id,
    kind: CHANGE_KINDS[action],
    topic: { verticalId: target.verticalId },
  });
}

export async function listComments(
  ctx: RequestContext,
  rawId: string,
  cursorText: string | undefined,
): Promise<CommentPage> {
  requirePermission(ctx.auth, 'application.read');
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  const secret = rateLimitSecret();
  const cursor = cursorText
    ? openCommentCursor(cursorText, applicationId, secret)
    : null;
  if (cursorText && !cursor)
    throw new ValidationError([{ path: 'query.cursor', code: 'custom' }]);
  const scopes = commentScopes(ctx.auth);
  const [readable, rows] = await Promise.all([
    findCommentApplication(ctx.db, scopes, applicationId),
    commentRows(ctx.db, scopes, commentsOfApplication(applicationId), {
      cursor,
      limit: COMMENT_PAGE_SIZE + 1,
    }),
  ]);
  if (!readable) throw new NotFoundError();
  const page = rows.slice(0, COMMENT_PAGE_SIZE);
  const last = page.at(-1);
  return {
    closedNotice: readable.closedNotice,
    items: page.map((row) => toCommentDto(row, ctx.auth.userId)),
    nextCursor:
      rows.length > COMMENT_PAGE_SIZE && last
        ? sealCommentCursor(last, applicationId, secret)
        : null,
  };
}

export async function createComment(
  ctx: RequestContext,
  rawId: string,
  input: CreateCommentInput,
  rawKey: string,
): Promise<CommentDto> {
  requirePermission(ctx.auth, 'application.read');
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ applicationId, ...input });
  const mentionIds = input.mentionIds ?? [];
  const requested = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, requested);

  return ctx.db.transaction(async (tx) => {
    const commentId = randomUUID();
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: 'comment.create',
      key,
      requestHash: hash,
      resourceId: commentId,
      now: requested,
      expiredBefore: new Date(requested.getTime() - IDEMPOTENCY_TTL_MS),
    });
    const authors = await lockAuthors(ctx, tx, mentionIds);
    const { auth } = authors;
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      return toCommentDto(
        await readComment(tx, auth, claim.resourceId),
        auth.userId,
      );
    }
    const target = await lockTarget(tx, auth, applicationId);
    if (!hasAnyGrant(auth, 'comment.create')) throw new ForbiddenError();
    assertMentionLimit(mentionIds);
    assertMentionable(authors, target, mentionIds);
    const now = ctx.clock.now();
    await insertComment(tx, {
      id: commentId,
      applicationId,
      authorId: auth.userId,
      body: input.body,
      now,
    });
    await addCommentMentions(tx, commentId, mentionIds, {
      now,
      closedAt: closedAt(target),
    });
    await recordChange(tx, ctx, 'added', commentId, target, now, mentionIds);
    return toCommentDto(await readComment(tx, auth, commentId), auth.userId);
  });
}

async function changeComment(
  ctx: RequestContext,
  rawId: string,
  mentionIds: readonly string[],
  apply: (step: {
    readonly tx: DbExecutor;
    readonly authors: Awaited<ReturnType<typeof lockAuthors>>;
    readonly auth: AuthContext;
    readonly row: CommentRow;
    readonly target: LockedTarget;
  }) => Promise<CommentRow>,
): Promise<CommentDto> {
  requirePermission(ctx.auth, 'application.read');
  const commentId = uuidOf(rawId);
  if (!commentId) throw new NotFoundError();
  await consumeCandidateWriteLimit(ctx, ctx.clock.now());

  return ctx.db.transaction(async (tx) => {
    const authors = await lockAuthors(ctx, tx, mentionIds);
    const { auth } = authors;
    const applicationId = await findCommentApplicationId(
      tx,
      commentScopes(auth),
      commentId,
    );
    if (!applicationId) throw new NotFoundError();
    const target = await lockTarget(tx, auth, applicationId);
    const row = await readComment(tx, auth, commentId);
    return toCommentDto(
      await apply({ tx, authors, auth, row, target }),
      auth.userId,
    );
  });
}

export const updateComment = (
  ctx: RequestContext,
  commentId: string,
  input: UpdateCommentInput,
): Promise<CommentDto> =>
  changeComment(
    ctx,
    commentId,
    input.mentionIds ?? [],
    async ({ tx, authors, auth, row, target }) => {
      if (row.authorId !== auth.userId) throw new ForbiddenError();
      assertMentionLimit(input.mentionIds ?? []);
      if (row.deleted || row.version !== input.expectedVersion)
        throw new ConflictError('STALE_STATE');
      const textChanged = row.body !== input.body;
      const kept = row.mentions.map((mention) => mention.userId);
      const wanted = input.mentionIds ?? kept;
      const added = wanted.filter((userId) => !kept.includes(userId));
      const removed = kept.filter((userId) => !wanted.includes(userId));
      if (!textChanged && added.length === 0 && removed.length === 0)
        return row;
      assertMentionable(authors, target, added);
      const now = ctx.clock.now();
      if (
        !(await bumpComment(tx, {
          id: row.id,
          expectedVersion: input.expectedVersion,
        }))
      )
        throw new ConflictError('STALE_STATE');
      if (textChanged)
        await appendCommentRevision(tx, {
          commentId: row.id,
          body: input.body,
          now,
        });
      await removeCommentMentions(tx, row.id, removed, now);
      await addCommentMentions(tx, row.id, added, {
        now,
        closedAt: closedAt(target),
      });
      await recordChange(tx, ctx, 'edited', row.id, target, now, added);
      return readComment(tx, auth, row.id);
    },
  );

export const deleteComment = (
  ctx: RequestContext,
  commentId: string,
  expectedVersion: number,
): Promise<CommentDto> =>
  changeComment(ctx, commentId, [], async ({ tx, auth, row, target }) => {
    if (row.authorId !== auth.userId && !row.deleteAny)
      throw new ForbiddenError();
    if (row.deleted || row.version !== expectedVersion)
      throw new ConflictError('STALE_STATE');
    const now = ctx.clock.now();
    const deletion = { at: now, by: auth.userId };
    if (!(await bumpComment(tx, { id: row.id, expectedVersion, deletion })))
      throw new ConflictError('STALE_STATE');
    await recordChange(tx, ctx, 'deleted', row.id, target, now);
    return readComment(tx, auth, row.id);
  });
