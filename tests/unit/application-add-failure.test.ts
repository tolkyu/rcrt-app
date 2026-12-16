import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { classifyAddFailure } from '@/lib/application-add';

describe('classifyAddFailure [STORY-CAND-03-3]', () => {
  it.each([
    [new ApiError(409, 'ACTIVE_APPLICATION_IN_GROUP'), 'inGroup'],
    [new ApiError(409, 'VACANCY_NOT_OPEN'), 'notOpen'],
    [new ApiError(409, 'CANDIDATE_VERTICAL_MISMATCH'), 'mismatch'],
    [new ApiError(409, 'IDEMPOTENCY_KEY_REUSED'), 'failed'],
    [new ApiError(400, 'OWNER_NOT_ELIGIBLE'), 'ownerNotEligible'],
    [
      new ApiError(400, 'VALIDATION_FAILED', [
        { path: 'body.ownerId', code: 'required' },
      ]),
      'ownerRequired',
    ],
    [
      new ApiError(400, 'VALIDATION_FAILED', [
        { path: 'body.ownerId', code: 'not_allowed' },
      ]),
      'ownerNotAllowed',
    ],
    [new ApiError(400, 'VALIDATION_FAILED'), 'failed'],
    [new ApiError(429, 'RATE_LIMITED'), 'rateLimited'],
    [new ApiError(403, 'FORBIDDEN'), 'forbidden'],
    [new ApiError(404, 'NOT_FOUND'), 'gone'],
    [new ApiError(401, 'UNAUTHENTICATED'), 'failed'],
    [new ApiError(500, 'INTERNAL'), 'failed'],
    [new TypeError('Failed to fetch'), 'network'],
  ])('%s -> %s', (error, expected) => {
    expect(classifyAddFailure(error)).toBe(expected);
  });
});
