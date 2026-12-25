import { and, asc, eq, exists, inArray, isNotNull } from 'drizzle-orm';
import { POLYGRAPH_HR_ROLES } from '../../lib/polygraph-options';
import type { DbExecutor } from '../db';
import { appUser, userRole } from '../db/schema';

export const isEligiblePolygraphHrRow = (
  user: { readonly isActive: boolean; readonly activatedAt: Date | null },
  role: { readonly role: string },
) =>
  (POLYGRAPH_HR_ROLES as readonly string[]).includes(role.role) &&
  user.isActive &&
  user.activatedAt !== null;

export const listEligiblePolygraphHr = (db: DbExecutor, verticalId: string) =>
  db
    .select({ id: appUser.id, fullName: appUser.fullName })
    .from(appUser)
    .where(
      and(
        eq(appUser.isActive, true),
        isNotNull(appUser.activatedAt),
        exists(
          db
            .select({ userId: userRole.userId })
            .from(userRole)
            .where(
              and(
                eq(userRole.userId, appUser.id),
                eq(userRole.verticalId, verticalId),
                inArray(userRole.role, [...POLYGRAPH_HR_ROLES]),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(appUser.fullName), asc(appUser.id));
