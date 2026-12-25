import { and, eq, isNull } from 'drizzle-orm';
import { privateNote } from '../db/schema';
import { candidateReadWhere } from './candidate-scope';
import type { AuthContext } from './context';

export function privateNoteScopes(ctx: AuthContext) {
  const own = eq(privateNote.authorId, ctx.userId);
  return {
    candidate: candidateReadWhere(ctx),
    own: and(own, isNull(privateNote.purgedAt))!,
    note: and(
      own,
      isNull(privateNote.deletedAt),
      isNull(privateNote.purgedAt),
    )!,
  };
}
