import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import {
  isPolygraphHrAssignment,
  POLYGRAPH_HR_ROLES,
} from '../../lib/polygraph-options';
import type { DbExecutor } from '../db';
import { appUser, userRole } from '../db/schema';

const activeUser = () =>
  and(eq(appUser.isActive, true), isNotNull(appUser.activatedAt));

export const headHrByVertical = (db: DbExecutor) =>
  db
    .select({
      verticalId: userRole.verticalId,
      people:
        sql<string>`jsonb_agg(jsonb_build_object('userId', ${appUser.id}, 'name', ${appUser.fullName}) order by ${appUser.fullName}, ${appUser.id})::text`.as(
          'people',
        ),
    })
    .from(userRole)
    .innerJoin(appUser, eq(appUser.id, userRole.userId))
    .where(and(eq(userRole.role, 'HEAD_HR'), activeUser()))
    .groupBy(userRole.verticalId)
    .as('head_hr');

export const isEligiblePolygraphHrRow = (
  user: { readonly isActive: boolean; readonly activatedAt: Date | null },
  role: { readonly role: string },
) =>
  isPolygraphHrAssignment(role) && user.isActive && user.activatedAt !== null;

export async function listEligiblePolygraphHrByVertical(
  db: DbExecutor,
  verticalIds: readonly string[],
) {
  if (!verticalIds.length) return [];
  return db
    .selectDistinct({
      id: appUser.id,
      fullName: appUser.fullName,
      verticalId: sql<string>`${userRole.verticalId}`,
    })
    .from(userRole)
    .innerJoin(appUser, eq(appUser.id, userRole.userId))
    .where(
      and(
        inArray(userRole.verticalId, verticalIds),
        inArray(userRole.role, [...POLYGRAPH_HR_ROLES]),
        activeUser(),
      ),
    )
    .orderBy(asc(appUser.fullName), asc(appUser.id));
}

export async function listEligiblePolygraphHr(
  db: DbExecutor,
  verticalId: string,
) {
  const rows = await listEligiblePolygraphHrByVertical(db, [verticalId]);
  return rows.map(({ id, fullName }) => ({ id, fullName }));
}
