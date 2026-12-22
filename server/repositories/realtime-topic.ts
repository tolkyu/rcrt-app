import { and, eq, exists, ne, or, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { appUser, userRole, vertical } from '../db/schema';

export async function listRealtimeVerticalIds(
  db: DbExecutor,
  userId: string,
  adminAssured: boolean,
): Promise<string[]> {
  const rows = await db
    .select({ id: vertical.id })
    .from(vertical)
    .where(
      exists(
        db
          .select({ one: sql`1` })
          .from(userRole)
          .innerJoin(appUser, eq(appUser.id, userRole.userId))
          .where(
            and(
              eq(userRole.userId, userId),
              eq(appUser.isActive, true),
              ne(userRole.role, 'FINANCE'),
              or(
                eq(userRole.verticalId, vertical.id),
                and(eq(userRole.role, 'ADMIN'), sql`${adminAssured}::boolean`),
              ),
            ),
          ),
      ),
    )
    .orderBy(vertical.id);
  return rows.map((row) => row.id);
}
