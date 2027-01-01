import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { StatisticsQuery, PeriodEcho } from '../../lib/schemas/statistics';
import type { AuthContext } from '../authz/context';
import { statisticsWhere } from '../authz/statistics-scope';
import type { DbExecutor } from '../db';
import { application, candidate, probation } from '../db/schema';
import {
  creditedOwner,
  statisticsFiltersWhere,
  statisticsLiveWhere,
  statisticsTimestampWhere,
} from './statistics';

export async function readStatisticsSummary(
  db: DbExecutor,
  auth: AuthContext,
  filters: StatisticsQuery,
  period: PeriodEcho,
) {
  const from =
    period.previousFrom < period.from ? period.previousFrom : period.from;
  const to = period.to > period.previousTo ? period.to : period.previousTo;
  const scope = (owner: SQL) =>
    and(
      statisticsLiveWhere(),
      statisticsWhere(auth, {
        verticalId: sql`${application.verticalId}`,
        recruiterId: owner,
      }),
      statisticsFiltersWhere(filters, owner),
    )!;
  const addedOwner = creditedOwner(sql`${application.createdAt}`);
  const hiredOwner = creditedOwner(sql`${probation.startDate}`, 'date');
  const passedOwner = creditedOwner(sql`${probation.actualEndDate}`, 'date');
  const added = db
    .select({
      metric: sql<string>`'added'`.as('metric'),
      candidateId: application.candidateId,
      day: sql<string>`(${application.createdAt} at time zone 'Europe/Kyiv')::date`.as(
        'day',
      ),
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(
      and(
        scope(addedOwner),
        sql`${application.sourceType} <> 'ROUTED'`,
        statisticsTimestampWhere(sql`${application.createdAt}`, from, to),
      ),
    );
  const hired = db
    .select({
      metric: sql<string>`'hired'`,
      candidateId: application.candidateId,
      day: sql<string>`${probation.startDate}`,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(probation, eq(probation.applicationId, application.id))
    .where(
      and(
        scope(hiredOwner),
        sql`${probation.startDate} between ${from}::date and ${to}::date`,
      ),
    );
  const passed = db
    .select({
      metric: sql<string>`'passed'`,
      candidateId: application.candidateId,
      day: sql<string>`${probation.actualEndDate}`,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(probation, eq(probation.applicationId, application.id))
    .where(
      and(
        scope(passedOwner),
        eq(probation.status, 'PASSED'),
        sql`${probation.actualEndDate} between ${from}::date and ${to}::date`,
      ),
    );
  const facts = added.unionAll(hired).unionAll(passed).as('statistics_facts');
  const count = (metric: string, start: string, end: string) =>
    sql<number>`count(distinct ${facts.candidateId}) filter (where ${facts.metric} = ${metric} and ${facts.day} between ${start}::date and ${end}::date)`.mapWith(
      Number,
    );
  const [row] = await db
    .select({
      added: count('added', period.from, period.to),
      previousAdded: count('added', period.previousFrom, period.previousTo),
      hired: count('hired', period.from, period.to),
      previousHired: count('hired', period.previousFrom, period.previousTo),
      passed: count('passed', period.from, period.to),
      previousPassed: count('passed', period.previousFrom, period.previousTo),
    })
    .from(facts);
  return row!;
}
