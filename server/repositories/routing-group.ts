import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { teamLeadPriority, vacancy, vacancyStageCount } from '../db/schema';
import { holdsEligibleTeamLeadSql } from './team-lead-eligibility';

export interface RoutingGroupKey {
  readonly positionId: string;
  readonly verticalId: string;
}

export function routingGroupQuery(
  db: Pick<DbExecutor, 'select'>,
  group: RoutingGroupKey,
) {
  return db
    .select({
      id: vacancy.id,
      status: vacancy.status,
      teamLeadId: vacancy.teamLeadId,
      teamLeadEligible: sql<boolean>`${holdsEligibleTeamLeadSql(
        sql`${vacancy}.team_lead_id`,
        sql`${vacancy}.vertical_id`,
      )}`,
      override: vacancy.tlPriorityOverride,
      leadPriority: teamLeadPriority.priority,
      headcount: vacancy.headcount,
      committedCount: sql<number>`(select coalesce(sum(${vacancyStageCount.count}), 0)::int
        from ${vacancyStageCount}
        where ${vacancyStageCount.vacancyId} = ${vacancy}.id
        and ${vacancyStageCount.stage} in ('PROBATION', 'PROBATION_PASSED'))`,
      createdAt: vacancy.createdAt,
      openedAt: vacancy.openedAt,
    })
    .from(vacancy)
    .leftJoin(
      teamLeadPriority,
      and(
        eq(teamLeadPriority.verticalId, vacancy.verticalId),
        eq(teamLeadPriority.userId, vacancy.teamLeadId),
      ),
    )
    .where(
      and(
        eq(vacancy.positionId, group.positionId),
        eq(vacancy.verticalId, group.verticalId),
        isNull(vacancy.deletedAt),
      ),
    )
    .orderBy(asc(vacancy.id));
}

export async function listRoutingGroup(
  db: Pick<DbExecutor, 'select'>,
  group: RoutingGroupKey,
) {
  const rows = await routingGroupQuery(db, group);
  return rows.map((row) => ({ ...row, deleted: false }));
}

export const onlyPublished = <T extends { readonly openedAt: Date | null }>(
  vacancies: readonly T[],
) => vacancies.filter(({ openedAt }) => openedAt !== null);
