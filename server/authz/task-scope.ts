import { and, isNull, sql, type SQL } from 'drizzle-orm';
import { candidate } from '../db/schema';
import {
  applicationCandidateRowReadWhere,
  applicationCandidateRowWriteWhere,
  applicationReadWhere,
  applicationWriteWhere,
  candidateRowReadWhere,
  type ApplicationWritePermission,
} from './candidate-scope';
import { commentScopes } from './comment-scope';
import { hasAnyGrant } from './can';
import type { AuthContext } from './context';
import type { PermissionCode } from './permissions';
import { bonusChangeScope, scopeWhere } from './scopes';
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
  readonly bonusDecide: SQL | null;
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
  writeWhere = applicationWriteWhere,
): SQL | null => {
  const narrowed = onlyScopes(ctx, permission, kinds);
  return narrowed ? writeWhere(narrowed, permission) : null;
};

function taskCandidateWhere(ctx: AuthContext): SQL {
  const reaching = applicationCandidateRowReadWhere({
    ...ctx,
    grants: new Map([
      ['application.read', ctx.grants.get('candidate.read') ?? []],
    ]),
  });
  return sql`case when ${and(
    reaching,
    isNull(candidate.deletedAt),
    isNull(candidate.mergedIntoId),
    isNull(candidate.purgedAt),
  )} then true else ${candidateRowReadWhere(ctx)} end`;
}

export function applicationTaskScopes(ctx: AuthContext): ApplicationTaskScopes {
  const comments = commentScopes(ctx);
  const where = (
    permission: ApplicationWritePermission,
    kinds: readonly ScopeKind[],
  ) => armWhere(ctx, permission, kinds, applicationCandidateRowWriteWhere);
  return {
    read: applicationCandidateRowReadWhere(ctx),
    candidate: taskCandidateWhere(ctx),
    decide: where('application.tl_decision', ['SUBMITTED_TO_ME']),
    screen: where('application.move.in_work', ['OWN', 'VERTICAL']),
    handOver: where('application.move.submitted_to_tl', ['OWN', 'VERTICAL']),
    escalate: where('application.tl_decision.on_behalf', [
      'VERTICAL',
      'GLOBAL',
    ]),
    manage: where('application.interview.manage', ['OWN', 'VERTICAL']),
    result: where('application.interview.reject', ['SUBMITTED_TO_ME']),
    request: where('application.interview.reschedule_request', [
      'SUBMITTED_TO_ME',
    ]),
    oversee: where('application.interview.manage', ['VERTICAL']),
    route: where('application.route', ['OWN', 'VERTICAL', 'GLOBAL']),
    routeForAny: where('application.route', ['VERTICAL', 'GLOBAL']),
    polygraphAssign: where('polygraph.assign', ['VERTICAL']),
    polygraphSchedule: where('polygraph.schedule', ['VERTICAL']),
    polygraphResult: where('polygraph.result.record', ['VERTICAL']),
    polygraphReview: where('polygraph.review', ['VERTICAL']),
    offerManage: where('offer.send', ['VERTICAL']),
    offerAnswer: where('offer.outcome.record', ['VERTICAL']),
    firstDay: where('application.move.probation', ['VERTICAL']),
    probationPass: where('probation.pass', ['SUBMITTED_TO_ME']),
    probationOverride: where('probation.pass.override', ['VERTICAL']),
    mention: and(comments.comment, comments.mention)!,
    bonusDecide: hasAnyGrant(ctx, 'bonus.amount.decide')
      ? scopeWhere(ctx, 'bonus.amount.read', bonusChangeScope)
      : null,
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
