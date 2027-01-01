import { z } from 'zod';

export const STATISTICS_PERIODS = [
  'CURRENT_MONTH',
  'LAST_MONTH',
  'QUARTER',
  'YEAR',
  'CUSTOM',
] as const;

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
