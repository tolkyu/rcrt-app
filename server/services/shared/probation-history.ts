import { z } from 'zod';
import type { ProbationHistoryType } from '../../../lib/candidate-history';
import type { ProbationFacts } from '../../../lib/schemas/probation-history';

const date = z.iso.date();
const closed = z.object({ startDate: date, actualEndDate: date });

export const PROBATION_FACTS: Record<
  ProbationHistoryType,
  z.ZodType<ProbationFacts>
> = {
  'probation.started': z
    .object({ startDate: date, plannedEndDate: date })
    .transform(({ startDate, plannedEndDate }) => ({
      startDate,
      endDate: plannedEndDate,
    })),
  'probation.passed': closed
    .extend({ early: z.boolean(), override: z.boolean() })
    .transform(({ actualEndDate, ...facts }) => ({
      ...facts,
      endDate: actualEndDate,
    })),
  'probation.failed': closed.transform(({ startDate, actualEndDate }) => ({
    startDate,
    endDate: actualEndDate,
  })),
  'probation.corrected': z
    .object({
      previousStartDate: date,
      startDate: date,
      previousPlannedEndDate: date,
      plannedEndDate: date,
    })
    .transform(({ previousPlannedEndDate, plannedEndDate, ...facts }) => ({
      ...facts,
      previousEndDate: previousPlannedEndDate,
      endDate: plannedEndDate,
    })),
  'probation.reopened': z
    .object({ previousActualEndDate: date })
    .transform(({ previousActualEndDate }) => ({
      endDate: previousActualEndDate,
    })),
};
