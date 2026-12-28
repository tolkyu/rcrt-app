import { and, type SQL } from 'drizzle-orm';
import {
  applicationReadWhere,
  applicationWriteWhere,
  candidateRowReadWhere,
  type ApplicationWritePermission,
} from './candidate-scope';
import { commentScopes } from './comment-scope';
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
  readonly manage: SQL | null;
  readonly result: SQL | null;
  readonly request: SQL | null;
  readonly oversee: SQL | null;
  readonly route: SQL | null;
  readonly routeForAny: SQL | null;
  readonly polygraphAssign: SQL | null;
  readonly polygraphSchedule: SQL | null;
  readonly polygraphResult: SQL | null;
  readonly polygraphReview: SQL | null;
  readonly offerManage: SQL | null;
  readonly offerAnswer: SQL | null;
  readonly firstDay: SQL | null;
  readonly probationPass: SQL | null;
  readonly probationOverride: SQL | null;
  readonly mention: SQL;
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

export function applicationTaskScopes(ctx: AuthContext): ApplicationTaskScopes {
  const comments = commentScopes(ctx);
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
    manage: armWhere(ctx, 'application.interview.manage', ['OWN', 'VERTICAL']),
    result: armWhere(ctx, 'application.interview.reject', ['SUBMITTED_TO_ME']),
    request: armWhere(ctx, 'application.interview.reschedule_request', [
      'SUBMITTED_TO_ME',
    ]),
    oversee: armWhere(ctx, 'application.interview.manage', ['VERTICAL']),
    route: armWhere(ctx, 'application.route', ['OWN', 'VERTICAL', 'GLOBAL']),
    routeForAny: armWhere(ctx, 'application.route', ['VERTICAL', 'GLOBAL']),
    polygraphAssign: armWhere(ctx, 'polygraph.assign', ['VERTICAL']),
    polygraphSchedule: armWhere(ctx, 'polygraph.schedule', ['VERTICAL']),
    polygraphResult: armWhere(ctx, 'polygraph.result.record', ['VERTICAL']),
    polygraphReview: armWhere(ctx, 'polygraph.review', ['VERTICAL']),
    offerManage: armWhere(ctx, 'offer.send', ['VERTICAL']),
    offerAnswer: armWhere(ctx, 'offer.outcome.record', ['VERTICAL']),
    firstDay: armWhere(ctx, 'application.move.probation', ['VERTICAL']),
    probationPass: armWhere(ctx, 'probation.pass', ['SUBMITTED_TO_ME']),
    probationOverride: armWhere(ctx, 'probation.pass.override', ['VERTICAL']),
    mention: and(comments.comment, comments.mention)!,
  };
}

export interface PolygraphQueueScopes {
  readonly read: SQL;
  readonly candidate: SQL;
  readonly head: SQL | null;
  readonly hr: SQL | null;
}

export function polygraphQueueScopes(ctx: AuthContext): PolygraphQueueScopes {
  return {
    read: applicationReadWhere(ctx),
    candidate: candidateRowReadWhere(ctx),
    head: armWhere(ctx, 'polygraph.assign', ['VERTICAL']),
    hr: armWhere(ctx, 'polygraph.assign.self', ['VERTICAL']),
  };
}
