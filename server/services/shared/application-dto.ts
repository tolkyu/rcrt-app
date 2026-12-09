import type { ApplicationDto } from '../../../lib/schemas/application';

export const toApplicationDto = (
  row: Omit<ApplicationDto, 'stageEnteredAt' | 'createdAt'> & {
    readonly stageEnteredAt: Date;
    readonly createdAt: Date;
  },
): ApplicationDto => ({
  id: row.id,
  candidateId: row.candidateId,
  vacancyId: row.vacancyId,
  verticalId: row.verticalId,
  positionId: row.positionId,
  stage: row.stage,
  ownerId: row.ownerId,
  sourcerId: row.sourcerId,
  sourceType: row.sourceType,
  version: row.version,
  stageEnteredAt: row.stageEnteredAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
});
