import { eq } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { rejectionReason } from '../db/schema';

export async function isSystemRejectionReason(
  db: DbExecutor,
  code: string | null,
): Promise<boolean> {
  if (code === null) return false;
  const [row] = await db
    .select({ offeredInForm: rejectionReason.offeredInForm })
    .from(rejectionReason)
    .where(eq(rejectionReason.code, code))
    .limit(1);
  return row ? !row.offeredInForm : false;
}
