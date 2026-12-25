import {
  and,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  notInArray,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import { CLOSED_APPLICATION_STAGES } from '../../lib/interview-options';
import {
  application,
  candidate,
  comment,
  commentMention,
  commentRevision,
  entityEvent,
} from '../db/schema';
import {
  applicationBeyondSubmittedWhere,
  applicationReadWhere,
  applicationWriteWhere,
  candidateRowReadWhere,
} from './candidate-scope';
import type { AuthContext } from './context';
import { stageOrdinal } from './types';

const TEAM_LEAD_RANK = stageOrdinal('SUBMITTED_TO_TL') + 1;

export function commentScopes(ctx: AuthContext) {
  const uncut = or(
    notInArray(application.stage, [...CLOSED_APPLICATION_STAGES]),
    applicationBeyondSubmittedWhere(ctx),
  )!;
  const asAtClose = (at: AnyColumn, author: AnyColumn): SQL =>
    or(uncut, lte(at, application.closedAt), eq(author, ctx.userId))!;
  const readableCandidate = sql`exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${candidateRowReadWhere(ctx)})`;
  const live = isNull(comment.deletedAt);
  return {
    application: and(applicationReadWhere(ctx), readableCandidate)!,
    closedNotice: and(
      inArray(application.stage, [...CLOSED_APPLICATION_STAGES]),
      gte(application.maxStageReached, TEAM_LEAD_RANK),
      applicationBeyondSubmittedWhere(ctx),
    )!,
    comment: asAtClose(comment.createdAt, comment.authorId),
    revision: and(
      live,
      asAtClose(commentRevision.writtenAt, comment.authorId),
    )!,
    mention: and(
      live,
      asAtClose(commentMention.addedAt, comment.authorId),
      or(
        isNull(commentMention.removedAt),
        sql`not coalesce(${asAtClose(commentMention.removedAt, comment.authorId)}, false)`,
      ),
    )!,
    event: asAtClose(entityEvent.occurredAt, entityEvent.actorId),
    deleteAny: applicationWriteWhere(ctx, 'comment.delete_any'),
  };
}
