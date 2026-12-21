import { or, type SQL } from 'drizzle-orm';
import { can, hasAnyGrant } from './can';
import { applicationWriteWhere } from './candidate-scope';
import type { AuthContext } from './context';
import type { ApplicationRef } from './types';

export const TL_DECISION_PERMISSIONS = [
  'application.tl_decision',
  'application.tl_decision.on_behalf',
] as const;
export type TlDecisionPermission = (typeof TL_DECISION_PERMISSIONS)[number];

export function tlDecisionPermission(
  ctx: AuthContext,
  resource: ApplicationRef,
): TlDecisionPermission | null {
  return (
    TL_DECISION_PERMISSIONS.find((permission) =>
      can(ctx, permission, resource),
    ) ?? null
  );
}

export const hasTlDecisionGrant = (ctx: AuthContext): boolean =>
  TL_DECISION_PERMISSIONS.some((permission) => hasAnyGrant(ctx, permission));

export function applicationTlDecisionWhere(ctx: AuthContext): SQL {
  return or(
    ...TL_DECISION_PERMISSIONS.map((permission) =>
      applicationWriteWhere(ctx, permission),
    ),
  )!;
}
