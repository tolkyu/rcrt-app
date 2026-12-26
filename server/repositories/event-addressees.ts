import {
  and,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  ne,
  or,
  type SQLWrapper,
} from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { appUser, entityEvent, userRole } from '../db/schema';

export async function listActiveInVertical(
  db: DbExecutor,
  verticalId: string,
  userIds: readonly string[],
  among?: SQLWrapper,
): Promise<string[]> {
  const rows = await db
    .select({ id: appUser.id })
    .from(appUser)
    .where(
      and(
        or(
          inArray(appUser.id, [...userIds]),
          among && inArray(appUser.id, among),
        ),
        eq(appUser.isActive, true),
        isNotNull(appUser.activatedAt),
        exists(
          db
            .select({ userId: userRole.userId })
            .from(userRole)
            .where(
              and(
                eq(userRole.userId, appUser.id),
                or(
                  eq(userRole.verticalId, verticalId),
                  eq(userRole.role, 'ADMIN'),
                ),
              ),
            ),
        ),
      ),
    )
    .orderBy(appUser.id);
  return rows.map((row) => row.id);
}

export const hrOfVertical = (
  db: DbExecutor,
  verticalId: string,
  exceptUserId: string,
) =>
  db
    .select({ userId: userRole.userId })
    .from(userRole)
    .where(
      and(
        eq(userRole.verticalId, verticalId),
        inArray(userRole.role, ['HEAD_HR', 'HR']),
        ne(userRole.userId, exceptUserId),
      ),
    );

export const headHrOfVertical = (
  db: DbExecutor,
  verticalId: string,
  exceptUserId: string,
) =>
  db
    .select({ userId: userRole.userId })
    .from(userRole)
    .where(
      and(
        eq(userRole.verticalId, verticalId),
        eq(userRole.role, 'HEAD_HR'),
        ne(userRole.userId, exceptUserId),
      ),
    );

export async function findHandedOverPayload(
  db: DbExecutor,
  applicationId: string,
) {
  const [row] = await db
    .select({ payload: entityEvent.payload })
    .from(entityEvent)
    .where(
      and(
        eq(entityEvent.applicationId, applicationId),
        eq(entityEvent.type, 'application.handed_over'),
      ),
    )
    .orderBy(desc(entityEvent.id))
    .limit(1);
  return row?.payload ?? null;
}

export async function listActiveHeadRecruiters(
  db: DbExecutor,
  verticalId: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: appUser.id })
    .from(appUser)
    .innerJoin(userRole, eq(userRole.userId, appUser.id))
    .where(
      and(
        eq(userRole.role, 'HEAD_RECRUITER'),
        eq(userRole.verticalId, verticalId),
        eq(appUser.isActive, true),
        isNotNull(appUser.activatedAt),
      ),
    )
    .orderBy(appUser.id);
  return rows.map((row) => row.id);
}
