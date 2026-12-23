import { ApiError, isSessionLoss } from '@/lib/api-client';
import type { Me } from '@/lib/schemas/me';

export type Denial = {
  readonly reason: 'session' | 'read' | 'scope';
  readonly code: string;
};

export const denialOf = (error: unknown): Denial | null =>
  error instanceof ApiError &&
  (isSessionLoss(error) ||
    error.status === 403 ||
    error.status === 404 ||
    error.code === 'MFA_REQUIRED')
    ? { reason: isSessionLoss(error) ? 'session' : 'read', code: error.code }
    : null;

export const grantStamp = (grants: Me['grants']) =>
  JSON.stringify(
    grants
      .map((grant) =>
        JSON.stringify({
          permission: grant.permission,
          scope: grant.scope,
          stage: grant.stage,
          verticalIds:
            grant.verticalIds === null ? null : [...grant.verticalIds].sort(),
        }),
      )
      .sort(),
  );

export const isTransientFailure = (error: unknown): boolean =>
  !(error instanceof ApiError) ||
  error.status === 0 ||
  error.status === 429 ||
  error.status >= 500;
