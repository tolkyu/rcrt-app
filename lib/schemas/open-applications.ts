import { z } from 'zod';
import { APPLICATION_STAGES } from '../candidate-options';
import {
  OPEN_APPLICATIONS_LIMIT,
  REASSIGN_REASON_MAX,
} from '../user-constants';
import { multilineReason } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

export const openApplicationsQuerySchema = z
  .object({
    keepVerticalIds: z
      .string()
      .max(2000)
      .transform((value) => value.split(','))
      .pipe(z.array(uuid))
      .optional()
      .meta({
        description:
          'Comma-separated verticals in which the user keeps a Recruiter or Head Recruiter role; their applications are left out. Omit for deactivation',
      }),
  })
  .strict();
export type OpenApplicationsQuery = z.output<
  typeof openApplicationsQuerySchema
>;

export const openApplicationsSchema = z
  .object({
    total: z.number().int().nonnegative(),
    items: z
      .array(
        z
          .object({
            applicationId: z.uuid(),
            version: z.number().int().positive(),
            stage: z.enum(APPLICATION_STAGES),
            candidateId: z.uuid(),
            candidateName: z.string().nullable(),
            vacancyId: z.uuid(),
            vacancyNumber: z.string(),
            vacancyTitle: z.string(),
            verticalId: z.uuid(),
            verticalName: z.string(),
          })
          .strict(),
      )
      .max(OPEN_APPLICATIONS_LIMIT),
    replacements: z.array(
      z
        .object({
          verticalId: z.uuid(),
          userId: z.uuid(),
          fullName: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
export type OpenApplications = z.output<typeof openApplicationsSchema>;

export const openPolygraphsQuerySchema = openApplicationsQuerySchema.extend({
  keepVerticalIds: openApplicationsQuerySchema.shape.keepVerticalIds.meta({
    description:
      'Comma-separated verticals in which the user keeps an HR or Head HR role; their polygraphs are left out. Omit for deactivation',
  }),
});
export type OpenPolygraphsQuery = z.output<typeof openPolygraphsQuerySchema>;

export const openPolygraphsSchema = openApplicationsSchema
  .pick({ total: true })
  .extend({
    items: z
      .array(openApplicationsSchema.shape.items.element.omit({ stage: true }))
      .max(OPEN_APPLICATIONS_LIMIT),
    assignees: openApplicationsSchema.shape.replacements,
  });
export type OpenPolygraphs = z.output<typeof openPolygraphsSchema>;

export const reassignApplicationOwnersSchema = z
  .object({
    reason: multilineReason(REASSIGN_REASON_MAX).meta({
      description:
        'Why the responsible recruiter changes (D113); never put in an event payload.',
    }),
    items: z
      .array(
        z
          .object({ applicationId: uuid, ownerId: uuid, expectedVersion })
          .strict(),
      )
      .min(1)
      .max(OPEN_APPLICATIONS_LIMIT)
      .refine(
        (items) =>
          new Set(items.map((item) => item.applicationId)).size ===
          items.length,
        'duplicate',
      ),
  })
  .strict()
  .meta({ id: 'ReassignApplicationOwners' });
export type ReassignApplicationOwnersInput = z.output<
  typeof reassignApplicationOwnersSchema
>;

export const reassignedApplicationsSchema = z
  .object({
    items: z.array(
      z
        .object({
          applicationId: z.uuid(),
          ownerId: z.uuid(),
          version: z.number().int().positive(),
        })
        .strict(),
    ),
  })
  .strict();
export type ReassignedApplications = z.output<
  typeof reassignedApplicationsSchema
>;
