import { foldSearch } from '../../lib/candidate-search';
import {
  POSSIBLE_DUPLICATE_RATE_LIMIT,
  type PossibleDuplicates,
  type PossibleDuplicatesQuery,
} from '../../lib/schemas/candidate-possible-duplicate';
import { requirePermission } from '../authz/can';
import {
  candidateContactsWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { findPossibleDuplicates } from '../repositories/candidate-possible-duplicate';
import { consumeRateLimit } from '../security/rate-limit';

export async function lookupPossibleDuplicates(
  ctx: RequestContext,
  body: PossibleDuplicatesQuery,
): Promise<PossibleDuplicates> {
  requirePermission(ctx.auth, 'candidate.read');
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [
      {
        namespace: 'candidate:possible-duplicate:user',
        value: ctx.auth.userId,
        limit: POSSIBLE_DUPLICATE_RATE_LIMIT.perUser,
      },
    ],
    POSSIBLE_DUPLICATE_RATE_LIMIT.windowSeconds,
  );
  const contacts = candidateContactsWhere(ctx.auth);
  if (!contacts) return { items: [] };
  const items = await findPossibleDuplicates(ctx.db, {
    foldedName: foldSearch(body.fullName),
    keys: {
      phoneE164: body.phone?.key ?? null,
      emailNormalized: body.email?.key ?? null,
      linkedinNormalized: body.linkedinUrl?.key ?? null,
    },
    excludeId: body.candidateId ?? null,
    readable: candidateReadWhere(ctx.auth),
    contacts,
  });
  return { items };
}
