import type { VacancyStageCounts } from './schemas/vacancy-application';

export const activeApplicationTotal = (counts: VacancyStageCounts): number =>
  counts.stages.reduce((sum, { count }) => sum + count, 0);
