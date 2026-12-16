import { writeAudit } from '../audit';
import { candidateReadWhere } from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { ConflictError, RateLimitedError } from '../http/errors';
import { describeError, logger } from '../observability/logger';
import {
  CandidateKeyTakenError,
  findCandidateByKeys,
  type CandidateKeys,
} from '../repositories/candidate';
import {
  DUPLICATE_HIDDEN_DAILY_LIMIT,
  reserveHiddenMatch,
  type HiddenMatchSlot,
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

export async function releaseSlot(slot: HiddenMatchSlot | null) {
  if (!slot) return;
  try {
    await slot.release();
  } catch (error) {
    logger.error({ err: describeError(error) }, 'Duplicate slot refund failed');
  }
}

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

export async function reserveDuplicateSlot(
  ctx: RequestContext,
  keys: CandidateKeys,
): Promise<HiddenMatchSlot | null> {
  if (!hasKey(keys)) return null;
  const reservation = await reserveHiddenMatch(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    ctx.auth.userId,
  );
  if ('slot' in reservation) return reservation.slot;
  if (reservation.firstCapped)
    await writeAudit(ctx.db, ctx, {
      action: 'candidate.duplicate_capped',
      result: 'DENIED',
      details: { limit: DUPLICATE_HIDDEN_DAILY_LIMIT },
    });
  throw new RateLimitedError(reservation.retryAfter);
}

export async function findDuplicate(
  ctx: RequestContext,
  db: DbExecutor,
  keys: CandidateKeys,
): Promise<DuplicateMatch | null> {
  if (!hasKey(keys)) return null;
  return lookupDuplicate(ctx, db, keys);
}

async function refuseDuplicate(
  ctx: RequestContext,
  slot: HiddenMatchSlot | null,
  outcome: DuplicateMatch,
): Promise<never> {
  if (outcome.match === 'VISIBLE') await releaseSlot(slot);
  await writeAudit(ctx.db, ctx, {
    action: 'candidate.duplicate_blocked',
    result: 'DENIED',
    details: { match: outcome.match },
  });
  throw duplicateConflict(outcome);
}

export async function refuseFailedWrite(
  ctx: RequestContext,
  keys: CandidateKeys,
  slot: HiddenMatchSlot | null,
  error: unknown,
): Promise<never> {
  if (error instanceof DuplicateFound)
    return refuseDuplicate(ctx, slot, error.outcome);
  if (error instanceof CandidateKeyTakenError) {
    const outcome = await lookupDuplicate(ctx, ctx.db, keys).catch(
      async (lookupError: unknown) => {
        await releaseSlot(slot);
        throw lookupError;
      },
    );
    return refuseDuplicate(ctx, slot, outcome ?? HIDDEN_MATCH);
  }
  await releaseSlot(slot);
  throw error;
}

export async function checkExactDuplicate(
  ctx: RequestContext,
  keys: CandidateKeys,
): Promise<DuplicateMatch | null> {
  const slot = await reserveDuplicateSlot(ctx, keys);
  let outcome: DuplicateMatch | null;
  try {
    outcome = await findDuplicate(ctx, ctx.db, keys);
  } catch (error) {
    await releaseSlot(slot);
    throw error;
  }
  if (!outcome || outcome.match === 'VISIBLE') await releaseSlot(slot);
  if (outcome)
    await writeAudit(ctx.db, ctx, {
      action: 'candidate.duplicate_blocked',
      result: 'DENIED',
      details: { match: outcome.match },
    });
  return outcome;
}
