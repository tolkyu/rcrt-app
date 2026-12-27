import { z } from 'zod';
import {
  POLYGRAPH_OUTCOMES,
  POLYGRAPH_STATES,
  POLYGRAPH_STATUSES,
} from '../polygraph-options';

export const polygraphStepperSchema = z.strictObject({
  state: z.enum(POLYGRAPH_STATES),
  scheduledAt: z.iso.datetime().nullable(),
});
export const polygraphRevisionSchema = z.strictObject({
  id: z.uuid(),
  revisionNo: z.number().int().positive(),
  outcome: z.enum(POLYGRAPH_OUTCOMES),
  comment: z.string().nullable(),
  fileId: z.uuid(),
  recordedBy: z.uuid(),
  recordedByName: z.string(),
  recordedByActive: z.boolean(),
  recordedAt: z.iso.datetime(),
  returnedBy: z.uuid().nullable(),
  returnedAt: z.iso.datetime().nullable(),
  returnComment: z.string().nullable(),
});
export const polygraphAttemptReadSchema = polygraphStepperSchema.extend({
  hrName: z.string().nullable(),
  city: z.string().nullable(),
  address: z.string().nullable(),
  directions: z.string().nullable(),
  result: z.enum(['PASSED', 'FAILED', 'NOT_CONFIRMED']).optional(),
  id: z.uuid().optional(),
  attemptNo: z.number().int().positive().optional(),
  status: z.enum(POLYGRAPH_STATUSES).optional(),
  hrUserId: z.uuid().nullable().optional(),
  noShowComment: z.string().nullable().optional(),
  reviewComment: z.string().nullable().optional(),
  reviewedAt: z.iso.datetime().nullable().optional(),
  reviewedBy: z.uuid().nullable().optional(),
  revisions: z.array(polygraphRevisionSchema).optional(),
});
export const POLYGRAPH_READ_ACTIONS = [
  'ASSIGN',
  'TAKE',
  'SCHEDULE',
  'NO_SHOW',
  'RESULT',
  'RETURN',
  'CONFIRM',
  'NOT_CONFIRM',
  'RETAKE',
  'REJECT',
] as const;
export const polygraphReadSchema = z.strictObject({
  latest: polygraphAttemptReadSchema.nullable(),
  attempts: z.array(polygraphAttemptReadSchema).optional(),
  actions: z.array(z.enum(POLYGRAPH_READ_ACTIONS)),
});
export type PolygraphRead = z.infer<typeof polygraphReadSchema>;

export const polygraphReadQuerySchema = z.strictObject({
  includePlanning: z.enum(['true', 'false']).optional(),
});
export const polygraphPlanningReadSchema = polygraphReadSchema.extend({
  schedule: z
    .strictObject({
      locationId: z.uuid().nullable(),
      city: z.string().nullable(),
      address: z.string().nullable(),
      scheduledAt: z.iso.datetime().nullable(),
    })
    .optional(),
  message: z
    .strictObject({
      kind: z.enum(['INVITATION', 'RESCHEDULED']),
      scheduledAt: z.iso.datetime(),
      city: z.string(),
      address: z.string(),
      directions: z.string().nullable(),
    })
    .optional(),
  cancellation: z.strictObject({ scheduledAt: z.iso.datetime() }).optional(),
});
export type PolygraphPlanningRead = z.infer<typeof polygraphPlanningReadSchema>;
