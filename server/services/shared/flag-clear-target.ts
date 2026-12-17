import { STAGES, type UserId, type VerticalId } from '../../authz/types';
import type { DbExecutor } from '../../db';
import { listCandidateApplicationFacts } from '../../repositories/candidate-flag';

const stageAt = (rank: number) =>
  STAGES[Math.min(Math.max(rank, 1), STAGES.length) - 1]!;

export async function flagClearTarget(
  db: DbExecutor,
  row: {
    readonly id: string;
    readonly verticalId: string;
    readonly sourcerId: string;
    readonly ownerId: string;
  },
) {
  const applications = await listCandidateApplicationFacts(db, row.id);
  return {
    type: 'candidate' as const,
    id: row.id,
    verticalId: row.verticalId as VerticalId,
    sourcerId: row.sourcerId as UserId,
    ownerId: row.ownerId as UserId,
    applications: applications.map((app) => ({
      id: app.id,
      verticalId: app.verticalId as VerticalId,
      stage: app.stage,
      maxStageReached: stageAt(app.maxStageReached),
      ownerId: app.ownerId as UserId,
      sourcerId: app.sourcerId as UserId,
      teamLeadId: app.teamLeadId as UserId | null,
      splitRecipientIds: [],
    })),
  };
}
