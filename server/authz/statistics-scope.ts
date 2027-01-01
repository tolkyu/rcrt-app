import { and, eq, inArray, type SQL } from 'drizzle-orm';
import type { AuthContext } from './context';
import { scopeWhere, type ScopeAdapter } from './scopes';

export function statisticsWhere(
  auth: AuthContext,
  columns: { readonly verticalId: SQL; readonly recruiterId: SQL },
): SQL {
  const adapter: ScopeAdapter<'statistics'> = {
    resource: 'statistics',
    VERTICAL: ({ verticalIds }) =>
      inArray(columns.verticalId, [...verticalIds]),
    OWN: ({ me, verticalIds }) =>
      and(
        inArray(columns.verticalId, [...verticalIds]),
        eq(columns.recruiterId, me),
      )!,
  };
  return scopeWhere(auth, 'statistics.funnel.read', adapter);
}
