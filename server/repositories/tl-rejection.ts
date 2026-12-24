import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application } from '../db/schema';

export interface TlRejectionKey {
  readonly candidateId: string;
  readonly positionId: string;
}

export function tlRejectionsQuery(
  db: Pick<DbExecutor, 'select'>,
  key: TlRejectionKey,
) {
  return db
    .select({
      teamLeadId: sql<string>`${application.teamLeadId}`,
      rejectedAt: sql`${application.tlRejectedAt}`.mapWith(
        application.tlRejectedAt,
      ),
    })
    .from(application)
    .where(
      and(
        eq(application.candidateId, key.candidateId),
        eq(application.positionId, key.positionId),
        isNotNull(application.tlRejectedAt),
        isNotNull(application.teamLeadId),
      ),
    );
}

export async function listTlRejections(
  db: Pick<DbExecutor, 'select'>,
  key: TlRejectionKey,
) {
  return tlRejectionsQuery(db, key);
}
