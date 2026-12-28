import { z } from 'zod';

export const probationFactsSchema = z.object({
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().optional(),
  previousStartDate: z.iso.date().optional(),
  previousEndDate: z.iso.date().optional(),
  early: z.boolean().optional(),
  override: z.boolean().optional(),
});
export type ProbationFacts = z.infer<typeof probationFactsSchema>;
