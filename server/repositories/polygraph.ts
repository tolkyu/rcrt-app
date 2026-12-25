import { sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { polygraph } from '../db/schema';

export async function insertUnassignedAttempt(
  db: DbExecutor,
  applicationId: string,
  now: Date,
) {
  await db
    .insert(polygraph)
    .values({
      applicationId,
      attemptNo: sql`(select coalesce(max(${polygraph.attemptNo}), 0) + 1 from ${polygraph} where ${polygraph.applicationId} = ${applicationId})`,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}
