import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-client';
import {
  classifyDeleteFailure,
  isRetryable,
  type DeleteFailure,
} from '@/lib/vacancy-delete';

describe('classifyDeleteFailure [STORY-ARCH-03-1]', () => {
  it.each<[unknown, DeleteFailure]>([
    [new ApiError(409, 'STALE_STATE'), 'stale'],
    [new ApiError(409, 'VACANCY_HAS_ACTIVE_APPLICATIONS'), 'blocked'],
    [new ApiError(409, 'VACANCY_IS_DRAFT'), 'draft'],
    [new ApiError(409, 'IDEMPOTENCY_KEY_REUSED'), 'keyConflict'],
    [new ApiError(409, 'OTHER_CODE'), 'failed'],
    [new ApiError(400, 'VALIDATION_FAILED'), 'invalid'],
    [new ApiError(429, 'RATE_LIMITED'), 'rateLimited'],
    [new ApiError(404, 'NOT_FOUND'), 'gone'],
    [new ApiError(403, 'FORBIDDEN'), 'forbidden'],
    [new ApiError(401, 'MFA_REQUIRED'), 'mfaRequired'],
    [new ApiError(401, 'UNAUTHENTICATED'), 'failed'],
    [new ApiError(500, 'INTERNAL'), 'failed'],
    [new TypeError('Failed to fetch'), 'network'],
    [new Error('boom'), 'failed'],
  ])('maps %j to %s', (error, expected) => {
    expect(classifyDeleteFailure(error)).toBe(expected);
  });

  it('retries with the same key only after a network or unknown failure', () => {
    const failures: DeleteFailure[] = [
      'stale',
      'blocked',
      'draft',
      'forbidden',
      'gone',
      'rateLimited',
      'mfaRequired',
      'invalid',
      'keyConflict',
      'network',
      'failed',
    ];
    expect(failures.filter(isRetryable)).toEqual(['network', 'failed']);
  });
});
