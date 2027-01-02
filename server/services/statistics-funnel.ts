import { STATISTICS_FUNNEL_STAGES } from '../../lib/statistics-filters';
import type {
  StatisticsQuery,
  StatisticsFunnel,
} from '../../lib/schemas/statistics';
import type { RequestContext } from '../context/request-context';
import { readStatisticsFunnel } from '../repositories/statistics-funnel';
import { resolveStatisticsQuery } from './statistics';

export async function getStatisticsFunnel(
  ctx: RequestContext,
  input: StatisticsQuery,
): Promise<StatisticsFunnel> {
  const { filters, period } = await resolveStatisticsQuery(ctx, input);
  const row = await readStatisticsFunnel(ctx.db, ctx.auth, filters, period);
  return {
    period,
    base: row.base,
    steps: STATISTICS_FUNNEL_STAGES.map((stage, index) => ({
      stage,
      value: Number(row.steps[index]),
    })),
  };
}
