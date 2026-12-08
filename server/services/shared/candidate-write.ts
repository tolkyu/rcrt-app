import { kyivDate } from '../../../lib/kyiv-date';
import { CANDIDATE_WRITE_RATE_LIMIT } from '../../../lib/schemas/candidate-create';
import { rateLimitSecret } from '../../config/runtime';
import type { RequestContext } from '../../context/request-context';
import { ValidationError } from '../../http/errors';
import { consumeRateLimit } from '../../security/rate-limit';

export function assertConsentNotFuture(
  now: Date,
  consentGivenOn: string | null | undefined,
): void {
  if (consentGivenOn && consentGivenOn > kyivDate(now))
    throw new ValidationError([
      { path: 'body.consentGivenOn', code: 'future_date' },
    ]);
}

export async function consumeCandidateWriteLimit(
  ctx: RequestContext,
  now: Date,
): Promise<void> {
  await consumeRateLimit(
    ctx.db,
    now,
    rateLimitSecret(),
    [
      {
        namespace: 'candidate:write:user',
        value: ctx.auth.userId,
        limit: CANDIDATE_WRITE_RATE_LIMIT.perUser,
      },
    ],
    CANDIDATE_WRITE_RATE_LIMIT.windowSeconds,
  );
}
