import { eq } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application } from '../db/schema';

export async function listCandidateApplicationFacts(
  db: DbExecutor,
  candidateId: string,
) {
  return db
    .select({
      id: application.id,
      verticalId: application.verticalId,
      stage: application.stage,
      maxStageReached: application.maxStageReached,
      ownerId: application.ownerId,
      sourcerId: application.sourcerId,
      teamLeadId: application.teamLeadId,
    })
    .from(application)
    .where(eq(application.candidateId, candidateId));
}
