import { z } from 'zod';

import {
  STATISTICS_FUNNEL_STAGES,
  STATISTICS_PERIODS,
} from '../statistics-filters';
export { STATISTICS_PERIODS } from '../statistics-filters';

const day = z.iso
  .date()
  .refine((value) => value >= '2020-01-01', { message: 'too_early' });

export const statisticsQuerySchema = z
  .object({
    period: z.enum(STATISTICS_PERIODS).default('CURRENT_MONTH'),
    from: day.optional(),
    to: day.optional(),
    verticalId: z.uuid().optional(),
    positionId: z.uuid().optional(),
    recruiterId: z.uuid().optional(),
    teamLeadId: z.uuid().optional(),
  })
  .strict();

export const statisticsPeriodSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  previousFrom: z.iso.date(),
  previousTo: z.iso.date(),
});

const namedOption = z.object({ id: z.uuid(), name: z.string() });
const personOption = z.object({
  id: z.uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});

export const statisticsOptionsSchema = z.object({
  verticals: z.array(namedOption),
  positions: z.array(namedOption),
  recruiters: z.array(personOption),
  teamLeads: z.array(personOption),
});

export type StatisticsQuery = z.infer<typeof statisticsQuerySchema>;
export type PeriodEcho = z.infer<typeof statisticsPeriodSchema>;
export type StatisticsOptions = z.infer<typeof statisticsOptionsSchema>;

const comparedCount = z.object({
  value: z.number().int().nonnegative(),
  previous: z.number().int().nonnegative().nullable(),
});
export const statisticsSummarySchema = z.object({
  period: statisticsPeriodSchema,
  added: comparedCount,
  hired: comparedCount,
  passed: comparedCount,
});
export type StatisticsSummary = z.infer<typeof statisticsSummarySchema>;

export const statisticsFunnelSchema = z.object({
  period: statisticsPeriodSchema,
  base: z.number().int().nonnegative(),
  steps: z.array(
    z.object({
      stage: z.enum(STATISTICS_FUNNEL_STAGES),
      value: z.number().int().nonnegative(),
    }),
  ),
});
export type StatisticsFunnel = z.infer<typeof statisticsFunnelSchema>;
