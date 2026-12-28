import { kyivDate } from '../../../lib/kyiv-date';
import type { Clock } from '../clock';
import { plannedEndDate, probationProgress } from './period';

export function stageEntryProgress(
  probation: { readonly startedAt: Date; readonly lengthDays: number },
  clock: Clock,
) {
  const startDate = kyivDate(probation.startedAt);
  const { day, length, daysLeft } = probationProgress(
    {
      startDate,
      days: probation.lengthDays,
      plannedEndDate: plannedEndDate(startDate, probation.lengthDays),
    },
    clock,
  );
  return { day, length, daysLeft };
}
