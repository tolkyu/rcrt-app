import type { DashboardKpi } from '../../lib/schemas/dashboard';
import {
  applicationReadWhere,
  candidateRowReadWhere,
} from '../authz/candidate-scope';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { countingAuthFromRolesGranting } from '../authz/context';
import { vacancyReadWhere } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import { readDashboardKpi } from '../repositories/dashboard-kpi';

export async function getDashboardKpi(
  ctx: RequestContext,
): Promise<DashboardKpi> {
  requirePermission(ctx.auth, 'dashboard.kpi.read');
  const auth = countingAuthFromRolesGranting(ctx.auth, 'dashboard.kpi.read');
  return readDashboardKpi(ctx.db, {
    now: ctx.clock.now(),
    application: applicationReadWhere(auth),
    candidate: hasAnyGrant(auth, 'candidate.read')
      ? candidateRowReadWhere(auth)
      : null,
    vacancy: hasAnyGrant(auth, 'vacancy.read')
      ? vacancyReadWhere(auth, 'OPEN')
      : null,
  });
}
