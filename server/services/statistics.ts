import { kyivDate } from '../../lib/kyiv-date';
import {
  statisticsQuerySchema,
  type StatisticsOptions,
  type StatisticsQuery,
} from '../../lib/schemas/statistics';
import { requirePermission } from '../authz/can';
import type { RequestContext } from '../context/request-context';
import { resolvePeriod } from '../domain/statistics/period';
import { NotFoundError } from '../http/errors';
import { listStatisticsOptionRows } from '../repositories/statistics';
import { consumeRateLimit } from '../security/rate-limit';

type Options = Awaited<ReturnType<typeof listStatisticsOptionRows>>;
const unique = <T extends { id: string }>(
  rows: readonly T[],
  label: (row: T) => string,
) =>
  [...new Map(rows.map((row) => [row.id, row])).values()].sort(
    (a, b) =>
      label(a).localeCompare(label(b), 'uk') || a.id.localeCompare(b.id),
  );

export function validateStatisticsFilters(
  input: StatisticsQuery,
  options: Options,
): void {
  if (
    input.verticalId &&
    !options.verticals.some((row) => row.id === input.verticalId)
  )
    throw new NotFoundError();
  const selected = (
    row: { id: string; verticalId: string | null },
    id: string,
  ) =>
    row.id === id && (!input.verticalId || row.verticalId === input.verticalId);
  if (
    input.positionId &&
    !options.positions.some((row) => selected(row, input.positionId!))
  )
    throw new NotFoundError();
  if (
    input.teamLeadId &&
    !options.teamLeads.some((row) => selected(row, input.teamLeadId!))
  )
    throw new NotFoundError();
  if (
    input.recruiterId &&
    !options.recruiters.some((row) => selected(row, input.recruiterId!))
  )
    throw new NotFoundError();
}

async function authorizeStatisticsRead(ctx: RequestContext): Promise<void> {
  requirePermission(ctx.auth, 'statistics.funnel.read');
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    process.env.AUTH_RATE_LIMIT_SECRET ?? '',
    [{ namespace: 'stats:user', value: ctx.auth.userId, limit: 120 }],
    60,
  );
}

export async function listStatisticsOptions(
  ctx: RequestContext,
): Promise<StatisticsOptions> {
  await authorizeStatisticsRead(ctx);
  const rows = await listStatisticsOptionRows(ctx.db, ctx.auth);
  const person = ({
    id,
    fullName,
    isActive,
  }: Options['recruiters'][number]) => ({ id, fullName, isActive });
  return {
    verticals: rows.verticals.sort(
      (a, b) => a.name.localeCompare(b.name, 'uk') || a.id.localeCompare(b.id),
    ),
    positions: unique(rows.positions, (row) => row.name).map(
      ({ id, name }) => ({ id, name }),
    ),
    teamLeads: unique(rows.teamLeads, (row) => row.fullName).map(person),
    recruiters: unique(rows.recruiters, (row) => row.fullName).map(person),
  };
}

export async function resolveStatisticsQuery(
  ctx: RequestContext,
  input: StatisticsQuery,
) {
  await authorizeStatisticsRead(ctx);
  const filters = statisticsQuerySchema.parse(input);
  const period = resolvePeriod(filters, kyivDate(ctx.clock.now()));
  const options = await listStatisticsOptionRows(ctx.db, ctx.auth);
  validateStatisticsFilters(filters, options);
  return { filters, period };
}
