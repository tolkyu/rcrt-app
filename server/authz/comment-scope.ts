import {
  and,
  eq,
  isNull,
  lte,
  notInArray,
  or,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import { CLOSED_APPLICATION_STAGES } from '../../lib/interview-options';
import {
  application,
  comment,
  commentMention,
  commentRevision,
  entityEvent,
} from '../db/schema';
import {
  applicationBeyondSubmittedWhere,
  applicationReadWhere,
  applicationWriteWhere,
} from './candidate-scope';
import type { AuthContext } from './context';

export function commentScopes(ctx: AuthContext) {
  const uncut = or(
    notInArray(application.stage, [...CLOSED_APPLICATION_STAGES]),
    applicationBeyondSubmittedWhere(ctx),
  )!;
  const asAtClose = (at: AnyColumn, author: AnyColumn): SQL =>
    or(uncut, lte(at, application.closedAt), eq(author, ctx.userId))!;
  const live = isNull(comment.deletedAt);
  return {
    application: applicationReadWhere(ctx),
    comment: asAtClose(comment.createdAt, comment.authorId),
    revision: and(
      live,
      asAtClose(commentRevision.writtenAt, comment.authorId),
    )!,
    mention: and(live, asAtClose(commentMention.addedAt, comment.authorId))!,
    event: asAtClose(entityEvent.occurredAt, entityEvent.actorId),
    deleteAny: applicationWriteWhere(ctx, 'comment.delete_any'),
  };
}
