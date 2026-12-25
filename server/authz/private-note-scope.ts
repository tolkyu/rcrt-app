import { and, eq, isNull } from 'drizzle-orm';
import { privateNote } from '../db/schema';
import { candidateReadWhere } from './candidate-scope';
import type { AuthContext } from './context';

export function privateNoteScopes(ctx: AuthContext) {
  return {
    candidate: candidateReadWhere(ctx),
    note: and(
      eq(privateNote.authorId, ctx.userId),
      isNull(privateNote.deletedAt),
    )!,
  };
}
