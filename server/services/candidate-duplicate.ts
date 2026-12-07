import { writeAudit } from '../audit';
import { candidateReadWhere } from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { ConflictError, RateLimitedError } from '../http/errors';
import {
  CandidateKeyTakenError,
  findCandidateByKeys,
  type CandidateKeys,
} from '../repositories/candidate';
import {
  countHiddenMatch,
  DUPLICATE_HIDDEN_DAILY_LIMIT,
  hiddenMatchRetryAfter,
} from '../security/rate-limit';

export type DuplicateMatch =
  | { readonly match: 'VISIBLE'; readonly candidateId: string }
  | { readonly match: 'HIDDEN' };

const HIDDEN_MATCH: DuplicateMatch = { match: 'HIDDEN' };

export class DuplicateFound extends Error {
  constructor(readonly outcome: DuplicateMatch) {
    super('DUPLICATE_FOUND');
  }
}

export class DuplicateCapReached extends RateLimitedError {}

export function duplicateConflict(outcome: DuplicateMatch): ConflictError {
  return new ConflictError('DUPLICATE_CANDIDATE', [], { ...outcome });
}

const hasKey = (keys: CandidateKeys) => Object.values(keys).some(Boolean);

async function lookupDuplicate(
  ctx: RequestContext,
  db: DbExecutor,
  keys: CandidateKeys,
): Promise<DuplicateMatch | null> {
  const found = await findCandidateByKeys(
    db,
    keys,
    candidateReadWhere(ctx.auth),
  );
  if (!found) return null;
  return found.readable
    ? { match: 'VISIBLE', candidateId: found.id }
    : HIDDEN_MATCH;
}

export async function findDuplicate(
  ctx: RequestContext,
  db: DbExecutor,
  keys: CandidateKeys,
): Promise<DuplicateMatch | null> {
  if (!hasKey(keys)) return null;
  const retryAfter = await hiddenMatchRetryAfter(
    db,
    ctx.clock.now(),
    rateLimitSecret(),
    ctx.auth.userId,
  );
  if (retryAfter !== null) throw new DuplicateCapReached(retryAfter);
  return lookupDuplicate(ctx, db, keys);
}

async function refuseDuplicate(
  ctx: RequestContext,
  outcome: DuplicateMatch,
): Promise<never> {
  await ctx.db.transaction(async (tx) => {
    if (outcome.match === 'HIDDEN')
      await countHiddenMatch(
        tx,
        ctx.clock.now(),
        rateLimitSecret(),
        ctx.auth.userId,
      );
    await writeAudit(tx, ctx, {
      action: 'candidate.duplicate_blocked',
      result: 'DENIED',
      details: { match: outcome.match },
    });
  });
  throw duplicateConflict(outcome);
}

async function refuseDuplicateCap(
  ctx: RequestContext,
  error: DuplicateCapReached,
): Promise<never> {
  await writeAudit(ctx.db, ctx, {
    action: 'candidate.duplicate_capped',
    result: 'DENIED',
    details: { limit: DUPLICATE_HIDDEN_DAILY_LIMIT },
  });
  throw error;
}

export async function refuseFailedCreate(
  ctx: RequestContext,
  keys: CandidateKeys,
  error: unknown,
): Promise<never> {
  if (error instanceof DuplicateFound)
    return refuseDuplicate(ctx, error.outcome);
  if (error instanceof CandidateKeyTakenError)
    return refuseDuplicate(
      ctx,
      (await lookupDuplicate(ctx, ctx.db, keys)) ?? HIDDEN_MATCH,
    );
  if (error instanceof DuplicateCapReached)
    return refuseDuplicateCap(ctx, error);
  throw error;
}
