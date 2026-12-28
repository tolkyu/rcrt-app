import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { probation } from '../db/schema';

export const probationPeriodColumns = {
  startDate: probation.startDate,
  days: probation.probationDays,
  plannedEndDate: probation.plannedEndDate,
};

export const probationPeriodJson = sql`case when ${probation.id} is not null then jsonb_build_object('startDate', ${probation.startDate}, 'days', ${probation.probationDays}, 'plannedEndDate', ${probation.plannedEndDate}) end`;

export const probationPeriodSchema = z.object({
  startDate: z.iso.date(),
  days: z.number().int(),
  plannedEndDate: z.iso.date(),
});

export type ProbationPeriodRow = z.infer<typeof probationPeriodSchema>;
