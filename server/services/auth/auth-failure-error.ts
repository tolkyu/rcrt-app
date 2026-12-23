import type { AuthFailure } from '@/server/auth/auth-failure';
import {
  AuthUnavailableError,
  NotFoundError,
  RateLimitedError,
  UnauthenticatedError,
  ValidationError,
  type DomainError,
} from '@/server/http/errors';

const PROVIDER_RETRY_SECONDS = 60;

export const CHALLENGE_REASONS = {
  code_rejected: 'CODE_INVALID',
  rate_limited: 'RATE_LIMITED',
  unavailable: 'AUTH_UNAVAILABLE',
} as const;

export function authFailureError(failure: AuthFailure): DomainError {
  switch (failure) {
    case 'code_rejected':
      return new ValidationError(
        [{ path: 'body.code', code: 'MFA_CODE_INVALID' }],
        'MFA_CODE_INVALID',
      );
    case 'rate_limited':
      return new RateLimitedError(PROVIDER_RETRY_SECONDS, 'AUTH_RATE_LIMITED');
    case 'unavailable':
      return new AuthUnavailableError();
    case 'session_lost':
      return new UnauthenticatedError('SESSION_EXPIRED');
    case 'factor_missing':
      return new NotFoundError();
    default:
      return failure satisfies never;
  }
}
