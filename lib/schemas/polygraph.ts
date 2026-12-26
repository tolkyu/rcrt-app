import { z } from 'zod';
import {
  POLYGRAPH_ADDRESS_MAX,
  POLYGRAPH_CITY_MAX,
  POLYGRAPH_NO_SHOW_COMMENT_MAX,
  POLYGRAPH_OUTCOMES,
  POLYGRAPH_RESULT_COMMENT_MAX,
} from '../polygraph-options';
import { hasOnlyVisibleChars } from '../visible-text';
import { scheduleInstant } from './application';
import { multilineReason } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

export const line = (max: number) =>
  z
    .string()
    .refine(hasOnlyVisibleChars, 'invalid_chars')
    .overwrite((value) => value.normalize('NFC').replace(/\s+/g, ' ').trim())
    .min(1)
    .max(max);

export const assignPolygraphSchema = z
  .strictObject({ expectedVersion, hrUserId: uuid })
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
