import { and, eq } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { rejectionReason } from '../db/schema';

export async function findTeamLeadRejectionReason(
  db: DbExecutor,
  code: string,
) {
  const [row] = await db
    .select({
      isActive: rejectionReason.isActive,
      requiresComment: rejectionReason.requiresComment,
    })
    .from(rejectionReason)
    .where(
      and(
        eq(rejectionReason.code, code),
        eq(rejectionReason.offeredToTeamLead, true),
      ),
    )
    .limit(1);
  return row ?? null;
}
