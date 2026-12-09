import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/api-client';
import { classifyCloneFailure } from '../../lib/vacancy-clone';

describe('classifyCloneFailure [STORY-VAC-05-1]', () => {
  it.each([
    [new ApiError(409, 'DRAFT_LIMIT_REACHED'), 'draftLimit'],
    [new ApiError(409, 'IDEMPOTENCY_KEY_REUSED'), 'failed'],
    [new ApiError(429, 'RATE_LIMITED'), 'rateLimited'],
    [new ApiError(404, 'NOT_FOUND'), 'gone'],
    [new ApiError(403, 'FORBIDDEN'), 'forbidden'],
    [new ApiError(401, 'MFA_REQUIRED'), 'mfaRequired'],
    [new ApiError(401, 'UNAUTHENTICATED'), 'failed'],
    [new ApiError(500, 'INTERNAL'), 'failed'],
    [new TypeError('Failed to fetch'), 'failed'],
  ])('maps %o to %s', (error, expected) => {
    expect(classifyCloneFailure(error)).toBe(expected);
  });
});
