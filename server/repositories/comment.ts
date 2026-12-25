import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { commentScopes } from '../authz/comment-scope';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  candidate,
  comment,
  commentMention,
  commentRevision,
  userRole,
} from '../db/schema';

type CommentScopes = ReturnType<typeof commentScopes>;

const targetColumns = {
  id: application.id,
  candidateId: application.candidateId,
  vacancyId: application.vacancyId,
  verticalId: application.verticalId,
  candidateVerticalId: sql<string>`(select ${candidate.verticalId} from ${candidate} where ${candidate.id} = ${application.candidateId})`,
  stage: application.stage,
  maxStageReached: application.maxStageReached,
  ownerId: application.ownerId,
  sourcerId: application.sourcerId,
  teamLeadId: application.teamLeadId,
  closedAt: application.closedAt,
};

const rowSchema = z.object({
  id: z.uuid(),
  createdAt: z.coerce.date(),
  version: z.number().int(),
  deleted: z.boolean(),
  authorId: z.uuid(),
  authorName: z.string(),
  authorActive: z.boolean(),
  authorRoles: z.array(z.string()),
  body: z.string().nullable(),
  revisionNo: z.number().int().nullable(),
  mentions: z.array(z.object({ userId: z.uuid(), fullName: z.string() })),
  deleteAny: z.boolean(),
});
export type CommentRow = z.output<typeof rowSchema>;

export interface CommentCursorPosition {
  readonly createdAt: Date;
  readonly id: string;
}

export async function commentRows(
  db: DbExecutor,
  scopes: CommentScopes,
  where: SQL,
  page: {
    readonly cursor: CommentCursorPosition | null;
    readonly limit: number;
  },
): Promise<CommentRow[]> {
  const { cursor, limit } = page;
  const rows = await db.execute(sql`
    select ${comment.id} as id, ${comment.createdAt} as "createdAt",
      ${comment.version} as version, ${comment.deletedAt} is not null as deleted,
      ${comment.authorId} as "authorId", author.full_name as "authorName",
      author.is_active as "authorActive",
      coalesce((select jsonb_agg(${userRole.role}) from ${userRole}
        where ${userRole.userId} = ${comment.authorId}
          and (${userRole.verticalId} = ${application.verticalId} or ${userRole.verticalId} is null)), '[]'::jsonb) as "authorRoles",
      shown.body, shown.revision_no as "revisionNo",
      coalesce((select jsonb_agg(jsonb_build_object('userId', mentioned.id, 'fullName', mentioned.full_name) order by ${commentMention.addedAt}, mentioned.id)
        from ${commentMention} join ${appUser} mentioned on mentioned.id = ${commentMention.userId}
        where ${commentMention.commentId} = ${comment.id} and ${scopes.mention}), '[]'::jsonb) as mentions,
      coalesce(${scopes.deleteAny}, false) as "deleteAny"
    from ${comment}
    join ${application} on ${application.id} = ${comment.applicationId}
    join ${appUser} author on author.id = ${comment.authorId}
    left join lateral (
      select ${commentRevision.body} as body, ${commentRevision.revisionNo} as revision_no
      from ${commentRevision}
      where ${commentRevision.commentId} = ${comment.id} and ${scopes.revision}
      order by ${commentRevision.revisionNo} desc limit 1
    ) shown on true
    where ${and(
      where,
      scopes.application,
      scopes.comment,
      cursor
        ? sql`(${comment.createdAt}, ${comment.id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`
        : undefined,
    )}
    order by ${comment.createdAt} desc, ${comment.id} desc
    limit ${limit}
  `);
  return z.array(rowSchema).parse([...rows]);
}

export const commentsOfApplication = (applicationId: string): SQL =>
  eq(comment.applicationId, applicationId);

export const commentById = (commentId: string): SQL =>
  eq(comment.id, commentId);

export async function findCommentApplication(
  db: DbExecutor,
  scopes: CommentScopes,
  applicationId: string,
) {
  const [row] = await db
    .select({
      ...targetColumns,
      closedNotice: sql`coalesce(${scopes.closedNotice}, false)`.mapWith(
        Boolean,
      ),
    })
    .from(application)
    .where(and(eq(application.id, applicationId), scopes.application))
    .limit(1);
  return row ?? null;
}

export async function lockCommentApplication(
  db: DbExecutor,
  scopes: CommentScopes,
  applicationId: string,
) {
  const [row] = await db
    .select(targetColumns)
    .from(application)
    .where(and(eq(application.id, applicationId), scopes.application))
    .for('share');
  return row ?? null;
}

export function listMentionCandidates(db: DbExecutor, verticalId: string) {
  return db
    .select({
      id: appUser.id,
      fullName: appUser.fullName,
      isActive: appUser.isActive,
      activatedAt: appUser.activatedAt,
      role: userRole.role,
      verticalId: userRole.verticalId,
    })
    .from(userRole)
    .innerJoin(appUser, eq(appUser.id, userRole.userId))
    .where(
      or(eq(userRole.verticalId, verticalId), isNull(userRole.verticalId)),
    );
}

export async function addCommentMentions(
  db: DbExecutor,
  commentId: string,
  userIds: readonly string[],
  change: { readonly now: Date; readonly closedAt: Date | null },
): Promise<void> {
  if (userIds.length === 0) return;
  const { now, closedAt } = change;
  const addedAgain = sql`excluded.added_at`;
  await db
    .insert(commentMention)
    .values(userIds.map((userId) => ({ commentId, userId, addedAt: now })))
    .onConflictDoUpdate({
      target: [commentMention.commentId, commentMention.userId],
      set: {
        removedAt: null,
        addedAt: closedAt
          ? sql`case when ${commentMention.removedAt} > ${closedAt.toISOString()}::timestamptz then ${commentMention.addedAt} else ${addedAgain} end`
          : addedAgain,
      },
    });
}

export async function removeCommentMentions(
  db: DbExecutor,
  commentId: string,
  userIds: readonly string[],
  now: Date,
): Promise<void> {
  if (userIds.length === 0) return;
  await db
    .update(commentMention)
    .set({ removedAt: now })
    .where(
      and(
        eq(commentMention.commentId, commentId),
        inArray(commentMention.userId, [...userIds]),
      ),
    );
}

export async function findCommentApplicationId(
  db: DbExecutor,
  scopes: CommentScopes,
  commentId: string,
) {
  const [row] = await db
    .select({ applicationId: comment.applicationId })
    .from(comment)
    .innerJoin(application, eq(application.id, comment.applicationId))
    .where(and(eq(comment.id, commentId), scopes.application, scopes.comment))
    .limit(1);
  return row?.applicationId ?? null;
}

export async function insertComment(
  db: DbExecutor,
  values: {
    readonly id: string;
    readonly applicationId: string;
    readonly authorId: string;
    readonly body: string;
    readonly now: Date;
  },
): Promise<void> {
  const { id, applicationId, authorId, body, now } = values;
  await db
    .insert(comment)
    .values({ id, applicationId, authorId, createdAt: now });
  await db
    .insert(commentRevision)
    .values({ commentId: id, revisionNo: 1, body, writtenAt: now });
}

export async function bumpComment(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly expectedVersion: number;
    readonly deletion?: { readonly at: Date; readonly by: string };
  },
): Promise<boolean> {
  const [row] = await db
    .update(comment)
    .set({
      version: sql`${comment.version} + 1`,
      ...(change.deletion
        ? { deletedAt: change.deletion.at, deletedBy: change.deletion.by }
        : {}),
    })
    .where(
      and(
        eq(comment.id, change.id),
        eq(comment.version, change.expectedVersion),
        isNull(comment.deletedAt),
      ),
    )
    .returning({ id: comment.id });
  return row !== undefined;
}

export async function appendCommentRevision(
  db: DbExecutor,
  values: {
    readonly commentId: string;
    readonly body: string;
    readonly now: Date;
  },
): Promise<void> {
  const { commentId, body, now } = values;
  await db.insert(commentRevision).values({
    commentId,
    revisionNo: sql`(select coalesce(max(r.revision_no), 0) + 1 from ${commentRevision} r where r.comment_id = ${commentId})`,
    body,
    writtenAt: now,
  });
}
