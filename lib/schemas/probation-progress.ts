import { z } from 'zod';
import { PROBATION_PHASES } from '../probation-options';

export const probationProgressSchema = z
  .strictObject({
    day: z.number().int().positive(),
    length: z.number().int().positive(),
    daysLeft: z.number().int().min(0),
    phase: z.enum(PROBATION_PHASES),
  })
  .meta({ id: 'ProbationProgress' });
