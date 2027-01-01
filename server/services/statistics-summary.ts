import type {
  StatisticsQuery,
  StatisticsSummary,
} from '../../lib/schemas/statistics';
import type { RequestContext } from '../context/request-context';
import { readStatisticsSummary } from '../repositories/statistics-summary';
import { resolveStatisticsQuery } from './statistics';

export async function getStatisticsSummary(
  ctx: RequestContext,
  input: StatisticsQuery,
): Promise<StatisticsSummary> {
  const { filters, period } = await resolveStatisticsQuery(ctx, input);
  const row = await readStatisticsSummary(ctx.db, ctx.auth, filters, period);
  return {
    period,
    added: { value: row.added, previous: row.previousAdded },
    hired: { value: row.hired, previous: row.previousHired },
    passed: { value: row.passed, previous: row.previousPassed },
  };
}
