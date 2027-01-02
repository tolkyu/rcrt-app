import { STATISTICS_FUNNEL_STAGES } from '../../lib/statistics-filters';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { StatisticsQuery, PeriodEcho } from '../../lib/schemas/statistics';
import type { AuthContext } from '../authz/context';
import { statisticsWhere } from '../authz/statistics-scope';
import type { DbExecutor } from '../db';
import { application, candidate } from '../db/schema';
import {
  creditedOwner,
  statisticsFiltersWhere,
  statisticsLiveWhere,
  statisticsTimestampWhere,
} from './statistics';

export async function readStatisticsFunnel(
  db: DbExecutor,
  auth: AuthContext,
  filters: StatisticsQuery,
  period: PeriodEcho,
) {
  const owner = creditedOwner(sql`${application.createdAt}`);
  const scope = () =>
    and(
      statisticsLiveWhere(),
      statisticsWhere(auth, {
        verticalId: sql`${application.verticalId}`,
        recruiterId: owner,
      }),
      statisticsFiltersWhere(filters, owner),
    );
  const cohort = db.$with('funnel_cohort').as(
    db
      .select({
        candidateId: application.candidateId,
        addedAt: sql<Date>`min(${application.createdAt})`.as('added_at'),
      })
      .from(application)
      .innerJoin(candidate, eq(candidate.id, application.candidateId))
      .where(
        and(
          scope(),
          sql`${application.sourceType} <> 'ROUTED'`,
          statisticsTimestampWhere(
            sql`${application.createdAt}`,
            period.from,
            period.to,
          ),
        ),
      )
      .groupBy(application.candidateId),
  );
  const reached = db.$with('funnel_reached').as(
    db
      .select({
        candidateId: application.candidateId,
        rank: sql<number>`max(${application.maxStageReached})`.as('rank'),
      })
      .from(cohort)
      .innerJoin(
        application,
        and(
          eq(application.candidateId, cohort.candidateId),
          sql`${application.createdAt} >= ${cohort.addedAt}`,
        ),
      )
      .innerJoin(candidate, eq(candidate.id, application.candidateId))
      .where(scope())
      .groupBy(application.candidateId),
  );
  const count = (condition?: SQL) =>
    sql<number>`count(*) ${condition ? sql`filter (where ${condition})` : sql``}`.mapWith(
      Number,
    );
  const [row] = await db
    .with(cohort, reached)
    .select({
      base: count(),
      steps: sql<number[]>`array[${sql.join(
        STATISTICS_FUNNEL_STAGES.map((_, index) =>
          count(sql`${reached.rank} >= ${index + 1}`),
        ),
        sql`, `,
      )}]`,
    })
    .from(reached);
  return row!;
}
