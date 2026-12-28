import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  isPolygraphHrAssignment,
  OPEN_POLYGRAPH_STATUSES,
} from '../../lib/polygraph-options';
import type { RoleAssignmentRef } from '../../lib/role-diff';
import {
  isSourcerAssignment,
  isTeamLeadAssignment,
  SOURCER_ROLES,
} from '../authz/types';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  candidate,
  polygraph,
  userRole,
  vacancy,
  vacancyRecruiter,
  vertical,
} from '../db/schema';
import { liveApplicationWhere } from './polygraph';

export function sourcerVerticals(roles: readonly RoleAssignmentRef[]) {
  return roles.flatMap((assignment) =>
    assignment.verticalId && isSourcerAssignment(assignment)
      ? [assignment.verticalId]
      : [],
  );
}

export async function userHasOpenVacancyWork(
  db: DbExecutor,
  userId: string,
  remainingRoles: readonly RoleAssignmentRef[] = [],
): Promise<boolean> {
  const teamLeadVerticals = remainingRoles.flatMap(({ role, verticalId }) =>
    isTeamLeadAssignment({ role }) && verticalId ? [verticalId] : [],
  );
  const recruiterVerticals = sourcerVerticals(remainingRoles);
  const open = inArray(vacancy.status, ['OPEN', 'ON_HOLD']);
  const hasProbation = sql`exists (select 1 from ${application} where ${application.vacancyId} = ${vacancy.id} and ${application.stage} = 'PROBATION' and ${application.deletedAt} is null)`;
  const [row] = await db
    .select({ id: vacancy.id })
    .from(vacancy)
    .where(
      and(
        isNull(vacancy.deletedAt),
        or(
          and(
            eq(vacancy.teamLeadId, userId),
            teamLeadVerticals.length
              ? notInArray(vacancy.verticalId, teamLeadVerticals)
              : undefined,
            or(open, hasProbation),
          ),
          and(
            open,
            sql`exists (select 1 from ${vacancyRecruiter} where ${vacancyRecruiter.vacancyId} = ${vacancy.id} and ${vacancyRecruiter.userId} = ${userId})`,
            recruiterVerticals.length
              ? notInArray(vacancy.verticalId, recruiterVerticals)
              : undefined,
          ),
        ),
      ),
    )
    .limit(1);
  return !!row;
}

function openApplicationWhere(
  userId: string,
  keptVerticalIds: readonly string[],
) {
  return and(
    eq(application.ownerId, userId),
    isNull(application.deletedAt),
    inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
    keptVerticalIds.length
      ? notInArray(application.verticalId, [...keptVerticalIds])
      : undefined,
  )!;
}

export function polygraphHrVerticals(roles: readonly RoleAssignmentRef[]) {
  return roles.flatMap((assignment) =>
    assignment.verticalId && isPolygraphHrAssignment(assignment)
      ? [assignment.verticalId]
      : [],
  );
}

function openPolygraphWhere(
  userId: string,
  keptVerticalIds: readonly string[],
) {
  return and(
    eq(polygraph.hrUserId, userId),
    inArray(polygraph.status, [...OPEN_POLYGRAPH_STATUSES]),
    eq(application.stage, 'POLYGRAPH'),
    isNull(application.deletedAt),
    liveApplicationWhere(),
    keptVerticalIds.length
      ? notInArray(application.verticalId, [...keptVerticalIds])
      : undefined,
  )!;
}

export async function userHasOpenWork(
  db: DbExecutor,
  userId: string,
  remainingRoles: readonly RoleAssignmentRef[] = [],
): Promise<boolean> {
  if (await userHasOpenVacancyWork(db, userId, remainingRoles)) return true;
  const [row] = await db
    .select({ id: application.id })
    .from(application)
    .where(openApplicationWhere(userId, sourcerVerticals(remainingRoles)))
    .limit(1);
  if (row) return true;
  const [attempt] = await db
    .select({ id: polygraph.id })
    .from(polygraph)
    .innerJoin(application, eq(application.id, polygraph.applicationId))
    .where(openPolygraphWhere(userId, polygraphHrVerticals(remainingRoles)))
    .limit(1);
  return !!attempt;
}

export async function listOpenPolygraphs(
  db: DbExecutor,
  query: {
    readonly userId: string;
    readonly scope: SQL;
    readonly assignScope: SQL;
    readonly candidateRead: SQL;
    readonly keptVerticalIds: readonly string[];
    readonly limit: number;
  },
) {
  const where = and(
    openPolygraphWhere(query.userId, query.keptVerticalIds),
    query.scope,
    query.assignScope,
  )!;
  const [items, [total]] = await Promise.all([
    db
      .select({
        applicationId: application.id,
        version: application.version,
        candidateId: application.candidateId,
        candidateName: sql<
          string | null
        >`case when ${query.candidateRead} then ${candidate.fullName} end`,
        vacancyId: application.vacancyId,
        vacancyNumber: vacancy.publicNo,
        vacancyTitle: vacancy.title,
        verticalId: application.verticalId,
        verticalName: vertical.name,
      })
      .from(polygraph)
      .innerJoin(application, eq(application.id, polygraph.applicationId))
      .innerJoin(candidate, eq(candidate.id, application.candidateId))
      .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
      .innerJoin(vertical, eq(vertical.id, application.verticalId))
      .where(where)
      .orderBy(asc(polygraph.createdAt), asc(polygraph.id))
      .limit(query.limit),
    db
      .select({ value: count() })
      .from(polygraph)
      .innerJoin(application, eq(application.id, polygraph.applicationId))
      .where(where),
  ]);
  return { items, total: total!.value };
}

export async function listOpenApplications(
  db: DbExecutor,
  query: {
    readonly userId: string;
    readonly scope: SQL;
    readonly reassignScope: SQL;
    readonly candidateRead: SQL;
    readonly keptVerticalIds: readonly string[];
    readonly limit: number;
  },
) {
  const where = and(
    openApplicationWhere(query.userId, query.keptVerticalIds),
    query.scope,
    query.reassignScope,
  )!;
  const [items, [total]] = await Promise.all([
    db
      .select({
        applicationId: application.id,
        version: application.version,
        stage: application.stage,
        candidateId: application.candidateId,
        candidateName: sql<
          string | null
        >`case when ${query.candidateRead} then ${candidate.fullName} end`,
        vacancyId: application.vacancyId,
        vacancyNumber: vacancy.publicNo,
        vacancyTitle: vacancy.title,
        verticalId: application.verticalId,
        verticalName: vertical.name,
      })
      .from(application)
      .innerJoin(candidate, eq(candidate.id, application.candidateId))
      .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
      .innerJoin(vertical, eq(vertical.id, application.verticalId))
      .where(where)
      .orderBy(asc(application.createdAt), asc(application.id))
      .limit(query.limit),
    db.select({ value: count() }).from(application).where(where),
  ]);
  return { items, total: total!.value };
}

export async function listReplacementOwners(
  db: DbExecutor,
  verticalIds: readonly string[],
  excludedUserIds: readonly string[],
) {
  if (verticalIds.length === 0) return [];
  return db
    .selectDistinct({
      verticalId: userRole.verticalId,
      userId: appUser.id,
      fullName: appUser.fullName,
    })
    .from(userRole)
    .innerJoin(appUser, eq(appUser.id, userRole.userId))
    .where(
      and(
        inArray(userRole.verticalId, [...verticalIds]),
        inArray(userRole.role, [...SOURCER_ROLES]),
        eq(appUser.isActive, true),
        isNotNull(appUser.activatedAt),
        notInArray(appUser.id, [...excludedUserIds]),
      ),
    )
    .orderBy(asc(appUser.fullName), asc(appUser.id));
}

export async function userExists(db: DbExecutor, userId: string) {
  const [row] = await db
    .select({ id: appUser.id })
    .from(appUser)
    .where(eq(appUser.id, userId))
    .limit(1);
  return !!row;
}
