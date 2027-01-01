import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  candidate,
  entityEvent,
  position,
  userRole,
  vertical,
} from '../db/schema';
import { scopeWhere, type ScopeAdapter } from '../authz/scopes';
import type { AuthContext } from '../authz/context';
import type { StatisticsQuery } from '../../lib/schemas/statistics';

export function creditedOwner(
  instant: SQL,
  kind: 'instant' | 'date' = 'instant',
): SQL<string> {
  const day =
    kind === 'date'
      ? sql`${instant}::date`
      : sql`(${instant} at time zone 'Europe/Kyiv')::date`;
  return sql<string>`coalesce((select (credit.payload->>'from')::uuid
    from ${entityEvent} credit
    where credit.application_id = ${application}.${sql.identifier('id')}
      and credit.type = 'application.owner_reassigned'
      and credit.occurred_at >= ((${day} + 1)::timestamp at time zone 'Europe/Kyiv')
    order by credit.occurred_at, credit.id limit 1), ${application}.${sql.identifier('owner_id')})`;
}

export const statisticsLiveWhere = () =>
  and(
    isNull(application.deletedAt),
    or(isNull(candidate.deletedAt), sql`${candidate.purgedAt} is not null`),
  )!;

export function statisticsFiltersWhere(
  filters: StatisticsQuery,
  recruiter: SQL,
): SQL {
  return (
    and(
      filters.verticalId
        ? eq(application.verticalId, filters.verticalId)
        : undefined,
      filters.positionId
        ? eq(application.positionId, filters.positionId)
        : undefined,
      filters.recruiterId ? eq(recruiter, filters.recruiterId) : undefined,
      filters.teamLeadId
        ? eq(application.teamLeadId, filters.teamLeadId)
        : undefined,
    ) ?? sql`true`
  );
}

export function statisticsTimestampWhere(
  instant: SQL,
  from: string,
  to: string,
): SQL {
  return sql`${instant} >= (${from}::date::timestamp at time zone 'Europe/Kyiv')
    and ${instant} < ((${to}::date + 1)::timestamp at time zone 'Europe/Kyiv')`;
}

function optionsVerticalWhere(
  auth: AuthContext,
  column: SQL,
  includeOwn = true,
): SQL {
  const adapter: ScopeAdapter<'statistics'> = {
    resource: 'statistics',
    VERTICAL: ({ verticalIds }) => inArray(column, [...verticalIds]),
    OWN: ({ verticalIds }) =>
      includeOwn ? inArray(column, [...verticalIds]) : sql`false`,
  };
  return scopeWhere(auth, 'statistics.funnel.read', adapter);
}

export async function listStatisticsOptionRows(
  db: DbExecutor,
  auth: AuthContext,
) {
  const former = alias(entityEvent, 'former');
  const recruiter = alias(appUser, 'recruiter');
  type Kind = 'vertical' | 'position' | 'teamLead' | 'recruiter';
  const verticals = db
    .select({
      kind: sql<Kind>`'vertical'`,
      id: vertical.id,
      label: vertical.name,
      isActive: sql<boolean>`true`,
      verticalId: sql<string>`${vertical.id}`,
    })
    .from(vertical)
    .where(optionsVerticalWhere(auth, sql`${vertical.id}`));
  const positions = db
    .select({
      kind: sql<Kind>`'position'`,
      id: position.id,
      label: position.name,
      isActive: sql<boolean>`true`,
      verticalId: sql<string>`${position.verticalId}`,
    })
    .from(position)
    .where(optionsVerticalWhere(auth, sql`${position.verticalId}`));
  const teamLeads = db
    .selectDistinct({
      kind: sql<Kind>`'teamLead'`,
      id: appUser.id,
      label: appUser.fullName,
      isActive: appUser.isActive,
      verticalId: sql<string>`${userRole.verticalId}`,
    })
    .from(userRole)
    .innerJoin(appUser, eq(appUser.id, userRole.userId))
    .where(
      and(
        eq(userRole.role, 'TEAM_LEAD'),
        optionsVerticalWhere(auth, sql`${userRole.verticalId}`),
      ),
    );
  const recruiterWhere = and(
    statisticsLiveWhere(),
    optionsVerticalWhere(auth, sql`${application.verticalId}`, false),
  );
  const owners = db
    .select({ id: application.ownerId, verticalId: application.verticalId })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(recruiterWhere)
    .union(
      db
        .select({
          id: sql<string>`(${former.payload}->>'from')::uuid`,
          verticalId: application.verticalId,
        })
        .from(application)
        .innerJoin(candidate, eq(candidate.id, application.candidateId))
        .innerJoin(
          former,
          and(
            eq(former.applicationId, application.id),
            eq(former.type, 'application.owner_reassigned'),
          ),
        )
        .where(recruiterWhere),
    )
    .as('statistics_owners');
  const recruiters = db
    .select({
      kind: sql<Kind>`'recruiter'`,
      id: recruiter.id,
      label: recruiter.fullName,
      isActive: recruiter.isActive,
      verticalId: sql<string>`${owners.verticalId}`,
    })
    .from(owners)
    .innerJoin(recruiter, eq(recruiter.id, owners.id));
  const rows = await verticals
    .unionAll(positions)
    .unionAll(teamLeads)
    .unionAll(recruiters);
  const people = (kind: Kind) =>
    rows
      .filter((row) => row.kind === kind)
      .map(({ id, label, isActive, verticalId }) => ({
        id,
        fullName: label,
        isActive,
        verticalId,
      }));
  return {
    verticals: rows
      .filter((row) => row.kind === 'vertical')
      .map(({ id, label }) => ({ id, name: label })),
    positions: rows
      .filter((row) => row.kind === 'position')
      .map(({ id, label, verticalId }) => ({ id, name: label, verticalId })),
    teamLeads: people('teamLead'),
    recruiters: people('recruiter'),
  };
}
