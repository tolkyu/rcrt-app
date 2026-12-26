import { pgErrorInfo } from '../db/errors';
import {
  ConflictError,
  DomainError,
  RateLimitedError,
  ValidationError,
} from './errors';
import { problemResponse } from './problem';

const triggerCode = /^[A-Z][A-Z0-9_]+$/;

const VISIBLE_UNIQUE_CONSTRAINTS: Readonly<Record<string, string>> = {
  vertical_name_uq: 'VERTICAL_NAME_TAKEN',
  position_name_uq: 'POSITION_NAME_TAKEN',
  polygraph_location_name_uq: 'LOCATION_NAME_TAKEN',
  user_role_uq: 'ROLE_ALREADY_ASSIGNED',
  user_invite_pending_uq: 'INVITE_ALREADY_PENDING',
  app_user_email_uq: 'INVITE_PENDING',
};

export function mapError(error: unknown, requestId: string): Response | null {
  if (error instanceof DomainError) {
    return problemResponse(error.status, error.code, requestId, {
      ...(error instanceof ValidationError ||
      (error instanceof ConflictError && error.errors.length > 0)
        ? { errors: error.errors }
        : {}),
      ...(error instanceof ConflictError && Object.keys(error.details).length
        ? { details: error.details }
        : {}),
      ...(error instanceof RateLimitedError
        ? { headers: { 'Retry-After': String(error.retryAfterSeconds) } }
        : {}),
    });
  }
  const pg = pgErrorInfo(error);
  if (pg?.sqlState === 'P0001' && triggerCode.test(pg.message)) {
    return problemResponse(409, pg.message, requestId);
  }
  if (
    pg?.sqlState === '23505' &&
    pg.constraint &&
    Object.hasOwn(VISIBLE_UNIQUE_CONSTRAINTS, pg.constraint)
  )
    return problemResponse(
      409,
      VISIBLE_UNIQUE_CONSTRAINTS[pg.constraint]!,
      requestId,
    );
  if (pg?.sqlState === '22P05' || pg?.sqlState === '22021')
    return problemResponse(400, 'VALIDATION_FAILED', requestId, {
      errors: [{ path: 'body', code: 'invalid_chars' }],
    });
  if (pg?.sqlState === '40001')
    return problemResponse(409, 'STALE_STATE', requestId);
  return null;
}
