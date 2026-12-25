import {
  COMMENT_ERRORS,
  COMMENT_MENTION_MAX,
  MENTIONABLE_MAX,
} from '../../lib/comment-options';
import type { Mentionable } from '../../lib/schemas/comment';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { commentScopes } from '../authz/comment-scope';
import {
  isClosedStage,
  mentionableRole,
  type MentionTarget,
} from '../authz/mention';
import { STAGES } from '../authz/types';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError, NotFoundError, ValidationError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findCommentApplication,
  listMentionCandidates,
  type lockCommentApplication,
} from '../repositories/comment';
import { consumeSearchRateLimit } from '../security/rate-limit';
import type { lockAuthors } from './shared/lock-authors';

type MentionRow = NonNullable<
  Awaited<ReturnType<typeof lockCommentApplication>>
>;

const nameOrder = new Intl.Collator('uk-UA');
const foldName = (name: string) =>
  name.normalize('NFC').toLocaleLowerCase('uk');

function refuseMentions(code: string): never {
  throw new ValidationError([{ path: 'body.mentionIds', code }]);
}

export function assertMentionLimit(mentionIds: readonly string[]): void {
  if (mentionIds.length > COMMENT_MENTION_MAX)
    refuseMentions(COMMENT_ERRORS.mentionsTooMany);
}

function mentionTarget(row: MentionRow): MentionTarget {
  return {
    id: row.id,
    verticalId: row.verticalId as MentionTarget['verticalId'],
    candidateVerticalId: row.candidateVerticalId,
    stage: row.stage,
    maxStageReached: STAGES[row.maxStageReached - 1]!,
    ownerId: row.ownerId as MentionTarget['ownerId'],
    sourcerId: row.sourcerId as MentionTarget['sourcerId'],
    teamLeadId: row.teamLeadId as MentionTarget['teamLeadId'],
  };
}

export const closedAt = (target: MentionRow): Date | null =>
  isClosedStage(target.stage) ? target.closedAt : null;

export function assertMentionable(
  authors: Awaited<ReturnType<typeof lockAuthors>>,
  target: MentionRow,
  userIds: readonly string[],
): void {
  const facts = mentionTarget(target);
  const readable = userIds.every((userId) => {
    const user = authors.locked.find((row) => row.id === userId);
    return (
      user !== undefined &&
      mentionableRole(authors.auth, facts, {
        ...user,
        roles: authors.roles.filter((role) => role.userId === userId),
      }) !== null
    );
  });
  if (!readable) refuseMentions(COMMENT_ERRORS.mentionNotReader);
}

export async function listMentionable(
  ctx: RequestContext,
  rawId: string,
  query: string | undefined,
): Promise<Mentionable> {
  requirePermission(ctx.auth, 'application.read');
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  const target = await findCommentApplication(
    ctx.db,
    commentScopes(ctx.auth),
    applicationId,
  );
  if (!target) throw new NotFoundError();
  if (!hasAnyGrant(ctx.auth, 'comment.create')) throw new ForbiddenError();
  await consumeSearchRateLimit(ctx, rateLimitSecret());
  const rows = await listMentionCandidates(ctx.db, target.verticalId);
  const facts = mentionTarget(target);
  const needle = foldName(query ?? '');
  const rank = (userId: string) => {
    const index = [target.ownerId, target.teamLeadId, target.sourcerId].indexOf(
      userId,
    );
    return index === -1 ? 3 : index;
  };
  const users = new Map<string, typeof rows>();
  for (const row of rows) {
    const held = users.get(row.id);
    if (held) held.push(row);
    else users.set(row.id, [row]);
  }
  const items = [...users.values()]
    .flatMap((held) => {
      const user = held[0]!;
      if (!foldName(user.fullName).includes(needle)) return [];
      const role = mentionableRole(ctx.auth, facts, { ...user, roles: held });
      return role ? [{ userId: user.id, fullName: user.fullName, role }] : [];
    })
    .sort(
      (a, b) =>
        rank(a.userId) - rank(b.userId) ||
        nameOrder.compare(a.fullName, b.fullName) ||
        a.userId.localeCompare(b.userId),
    );
  return { items: items.slice(0, MENTIONABLE_MAX) };
}
