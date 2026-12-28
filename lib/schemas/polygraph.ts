import { z } from 'zod';
import {
  POLYGRAPH_ADDRESS_MAX,
  POLYGRAPH_CITY_MAX,
  POLYGRAPH_NO_SHOW_COMMENT_MAX,
  POLYGRAPH_OUTCOMES,
  POLYGRAPH_RESULT_COMMENT_MAX,
  POLYGRAPH_RETAKE_COMMENT_MAX,
  POLYGRAPH_RETURN_COMMENT_MAX,
  POLYGRAPH_REVIEW_COMMENT_MAX,
  POLYGRAPH_REVIEW_DECISIONS,
} from '../polygraph-options';
import { hasOnlyVisibleChars } from '../visible-text';
import { APPLICATION_CLOSE_COMMENT_MAX, scheduleInstant } from './application';
import { multilineReason, multilineText } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

const collapsedText = () =>
  z
    .string()
    .refine(hasOnlyVisibleChars, 'invalid_chars')
    .overwrite((value) => value.normalize('NFC').replace(/\s+/g, ' ').trim());

export const line = (max: number) => collapsedText().min(1).max(max);

export const optionalLine = (max: number) => collapsedText().max(max);

export const assignPolygraphSchema = z
  .strictObject({
    expectedVersion,
    hrUserId: uuid,
    handover: z.literal(true).optional().meta({
      description:
        'Handover before a deactivation or role removal (ROLE-06); only it may reassign an attempt that waits for review.',
    }),
  })
  .meta({ id: 'AssignPolygraph' });
export type AssignPolygraphInput = z.output<typeof assignPolygraphSchema>;

export const schedulePolygraphSchema = z
  .strictObject({
    expectedVersion,
    locationId: uuid.optional(),
    city: line(POLYGRAPH_CITY_MAX),
    address: line(POLYGRAPH_ADDRESS_MAX),
    scheduledAt: scheduleInstant.meta({
      description:
        'Start of the session as an instant with an offset, years 2000 to 2100.',
    }),
  })
  .meta({ id: 'SchedulePolygraph' });
export type SchedulePolygraphInput = z.output<typeof schedulePolygraphSchema>;

export const polygraphNoShowSchema = z
  .strictObject({
    expectedVersion,
    comment: multilineReason(POLYGRAPH_NO_SHOW_COMMENT_MAX),
  })
  .meta({ id: 'PolygraphNoShow' });
export type PolygraphNoShowInput = z.output<typeof polygraphNoShowSchema>;

export const polygraphResultSchema = z
  .strictObject({
    expectedVersion,
    fileId: uuid.optional(),
    outcome: z.enum(POLYGRAPH_OUTCOMES),
    comment: multilineReason(POLYGRAPH_RESULT_COMMENT_MAX),
  })
  .meta({ id: 'PolygraphResult' });
export type PolygraphResultInput = z.output<typeof polygraphResultSchema>;

const [confirm, notConfirm] = POLYGRAPH_REVIEW_DECISIONS;

export const reviewPolygraphSchema = z
  .discriminatedUnion('decision', [
    z.strictObject({
      expectedVersion,
      decision: z.literal(confirm),
      comment: multilineText(POLYGRAPH_REVIEW_COMMENT_MAX)
        .transform((value) => value || undefined)
        .optional(),
    }),
    z.strictObject({
      expectedVersion,
      decision: z.literal(notConfirm),
      comment: multilineReason(POLYGRAPH_REVIEW_COMMENT_MAX),
    }),
  ])
  .meta({ id: 'ReviewPolygraph' });
export type ReviewPolygraphInput = z.output<typeof reviewPolygraphSchema>;

export const returnPolygraphResultSchema = z
  .strictObject({
    expectedVersion,
    comment: multilineReason(POLYGRAPH_RETURN_COMMENT_MAX),
  })
  .meta({ id: 'ReturnPolygraphResult' });
export type ReturnPolygraphResultInput = z.output<
  typeof returnPolygraphResultSchema
>;

export const retakePolygraphSchema = z
  .strictObject({
    expectedVersion,
    hrUserId: uuid,
    comment: multilineReason(POLYGRAPH_RETAKE_COMMENT_MAX),
  })
  .meta({ id: 'RetakePolygraph' });
export type RetakePolygraphInput = z.output<typeof retakePolygraphSchema>;

export const rejectAfterPolygraphSchema = z
  .strictObject({
    expectedVersion,
    reasonCode: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]*$/)
      .max(60),
    comment: multilineReason(APPLICATION_CLOSE_COMMENT_MAX),
  })
  .meta({ id: 'RejectAfterPolygraph' });
export type RejectAfterPolygraphInput = z.output<
  typeof rejectAfterPolygraphSchema
>;

export const polygraphResultParamsSchema = z.object({
  applicationId: uuid,
  resultId: uuid,
});

export const polygraphAssigneesSchema = z
  .strictObject({
    items: z.array(z.strictObject({ id: z.uuid(), fullName: z.string() })),
  })
  .meta({ id: 'PolygraphAssignees' });
export type PolygraphAssignees = z.output<typeof polygraphAssigneesSchema>;
