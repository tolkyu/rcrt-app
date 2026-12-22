import type { SQL } from 'drizzle-orm';
import {
  applicationReadWhere,
  applicationWriteWhere,
  candidateRowReadWhere,
  type ApplicationWritePermission,
} from './candidate-scope';
import type { AuthContext } from './context';
import type { PermissionCode } from './permissions';
import type { ScopeKind } from './types';

export interface ApplicationTaskScopes {
  readonly read: SQL;
  readonly candidate: SQL;
  readonly decide: SQL | null;
  readonly screen: SQL | null;
  readonly handOver: SQL | null;
  readonly escalate: SQL | null;
}

function onlyScopes(
  ctx: AuthContext,
  permission: PermissionCode,
  kinds: readonly ScopeKind[],
): AuthContext | null {
  const kept = (ctx.grants.get(permission) ?? []).filter(({ scope }) =>
    kinds.includes(scope.kind),
  );
  if (kept.length === 0) return null;
  return { ...ctx, grants: new Map([[permission, kept]]) };
}

const armWhere = (
  ctx: AuthContext,
  permission: ApplicationWritePermission,
  kinds: readonly ScopeKind[],
): SQL | null => {
  const narrowed = onlyScopes(ctx, permission, kinds);
  return narrowed ? applicationWriteWhere(narrowed, permission) : null;
};

/** Tasks are for people who act: a global grant (Admin) yields only the escalation arm, never other people's own work. */
export function applicationTaskScopes(ctx: AuthContext): ApplicationTaskScopes {
  return {
    read: applicationReadWhere(ctx),
    candidate: candidateRowReadWhere(ctx),
    decide: armWhere(ctx, 'application.tl_decision', ['SUBMITTED_TO_ME']),
    screen: armWhere(ctx, 'application.move.in_work', ['OWN', 'VERTICAL']),
    handOver: armWhere(ctx, 'application.move.submitted_to_tl', [
      'OWN',
      'VERTICAL',
    ]),
    escalate: armWhere(ctx, 'application.tl_decision.on_behalf', [
      'VERTICAL',
      'GLOBAL',
    ]),
  };
}
