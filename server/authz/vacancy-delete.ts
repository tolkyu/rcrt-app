import { can } from './can';
import type { AuthContext } from './context';
import { STAGES, type Stage, type UserId, type VacancyRef } from './types';
import { hasGrantCovering } from './vacancy-assignment';

export interface DeletableVacancy {
  readonly id: string;
  readonly verticalId: string;
  readonly status: VacancyRef['status'];
  readonly createdBy: string;
  readonly teamLeadId: string | null;
  readonly recruiterInitiated: boolean;
  readonly openedAt: Date | null;
}

export const stageOfRank = (rank: number | null): Stage | null =>
  rank === null ? null : (STAGES[rank - 1] ?? null);

export const isDraftLike = (vacancy: {
  readonly status: VacancyRef['status'];
  readonly openedAt: Date | null;
}) =>
  vacancy.status === 'DRAFT' ||
  (vacancy.status === 'CANCELLED' && vacancy.openedAt === null);

export function mayDeleteVacancy(
  ctx: AuthContext,
  vacancy: DeletableVacancy,
  maxStageRank: number | null,
): boolean {
  return can(ctx, 'vacancy.delete', {
    type: 'vacancy',
    id: vacancy.id,
    verticalId: vacancy.verticalId as VacancyRef['verticalId'],
    status: vacancy.status,
    teamLeadId: vacancy.teamLeadId as UserId | null,
    createdBy: vacancy.createdBy as UserId,
    neverOpened: vacancy.openedAt === null,
    recruiterInitiated: vacancy.recruiterInitiated,
    assignedRecruiterIds: [],
    maxApplicationStage: stageOfRank(maxStageRank),
  });
}

export const coversVacancyDelete = (
  ctx: AuthContext,
  verticalId: VacancyRef['verticalId'],
) => hasGrantCovering(ctx, 'vacancy.delete', verticalId);
