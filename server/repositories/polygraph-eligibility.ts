import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import {
  isPolygraphHrAssignment,
  POLYGRAPH_HR_ROLES,
} from '../../lib/polygraph-options';
import type { DbExecutor } from '../db';
import { appUser, userRole } from '../db/schema';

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
        eq(appUser.isActive, true),
        isNotNull(appUser.activatedAt),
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
