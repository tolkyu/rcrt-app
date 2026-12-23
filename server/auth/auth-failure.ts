import { logger } from '../observability/logger';

export type AuthFailure =
  | 'code_rejected'
  | 'rate_limited'
  | 'unavailable'
  | 'session_lost'
  | 'factor_missing';

export type AuthResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly failure: AuthFailure };

const REJECTED_CODES = new Set([
  'mfa_verification_failed',
  'mfa_verification_rejected',
]);

const SESSION_CODES = new Set([
  'bad_jwt',
  'no_authorization',
  'refresh_token_already_used',
  'refresh_token_not_found',
  'session_expired',
  'session_not_found',
  'user_banned',
  'user_not_found',
]);

export function authFailure<T>(error: {
  readonly name: string;
  readonly status?: number | undefined;
  readonly code?: string | undefined;
}): Extract<AuthResult<T>, { ok: false }> {
  const code = error.code ?? '';
  const failure: AuthFailure =
    error.name === 'AuthSessionMissingError' || SESSION_CODES.has(code)
      ? 'session_lost'
      : error.status === 429 || code === 'over_request_rate_limit'
        ? 'rate_limited'
        : REJECTED_CODES.has(code)
          ? 'code_rejected'
          : code === 'mfa_factor_not_found'
            ? 'factor_missing'
            : 'unavailable';
  if (failure === 'unavailable')
    logger.warn(
      { status: error.status, code: error.code },
      'auth provider unavailable',
    );
  return { ok: false, failure };
}
