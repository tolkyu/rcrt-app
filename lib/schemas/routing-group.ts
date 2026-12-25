import { z } from 'zod';

export const ROUTING_GROUP_SKIP_REASONS = ['FULL', 'NO_TEAM_LEAD'] as const;
export const ROUTING_PRIORITY_SOURCES = ['VACANCY', 'VERTICAL'] as const;

export const routingGroupSchema = z
  .object({
    autoRouting: z.boolean(),
    items: z.array(
      z
        .object({
          vacancyId: z.uuid(),
          publicNo: z.number().int().positive(),
          title: z.string(),
          teamLeadName: z.string().nullable(),
          priority: z.number().int().nullable(),
          prioritySource: z.enum(ROUTING_PRIORITY_SOURCES).nullable(),
          skip: z.enum(ROUTING_GROUP_SKIP_REASONS).nullable(),
          canOpen: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict()
  .meta({ id: 'RoutingGroup' });
export type RoutingGroup = z.output<typeof routingGroupSchema>;
