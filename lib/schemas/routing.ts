import { z } from 'zod';
import { HANDOVER_OFFERS } from '../routing-offers';

const uuid = z.uuid();

export const ROUTING_SKIP_REASONS = [
  'DELETED',
  'NOT_OPEN',
  'NO_TEAM_LEAD',
  'FULL',
  'SOURCE_VACANCY',
  'REJECTED_RECENTLY',
] as const;

export const routingOptionsSchema = z
  .object({
    offer: z.enum(HANDOVER_OFFERS),
    version: z.number().int().positive(),
    items: z.array(
      z
        .object({
          vacancyId: uuid,
          publicNo: z.number().int().positive(),
          title: z.string(),
          teamLeadName: z.string().nullable(),
          priority: z.number().int().nullable(),
          skip: z.enum(ROUTING_SKIP_REASONS).nullable(),
          rejectedOn: z.iso.date().nullable().meta({
            description:
              'Kyiv date of the latest rejection by this Team Lead, only for `REJECTED_RECENTLY`',
          }),
        })
        .strict(),
    ),
    owner: z
      .object({
        defaultOwnerId: uuid.nullable(),
        items: z.array(z.object({ id: uuid, fullName: z.string() }).strict()),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type RoutingOptions = z.output<typeof routingOptionsSchema>;

export const routeToNextTeamLeadSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    vacancyId: uuid,
    ownerId: uuid.optional().meta({
      description:
        'New responsible recruiter. Only when the offer needs one: the owner is no longer eligible and neither the sourcer nor the candidate owner is',
    }),
  })
  .strict();
export type RouteToNextTeamLeadInput = z.output<
  typeof routeToNextTeamLeadSchema
>;
