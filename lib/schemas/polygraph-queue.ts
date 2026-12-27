import { z } from 'zod';
import { POLYGRAPH_QUEUE_PAGE, POLYGRAPH_STATES } from '../polygraph-options';

const CURSOR =
  /^[01]_(infinity|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const isInstant = (value: string) =>
  value === 'infinity' || !Number.isNaN(Date.parse(value));

export const polygraphQueueQuerySchema = z.strictObject({
  cursor: z
    .string()
    .max(128)
    .regex(CURSOR)
    .refine((value) => value.split('_').slice(1, 3).every(isInstant), {
      message: 'invalid_cursor',
    })
    .meta({ description: 'Opaque `nextCursor` from the previous page.' })
    .optional(),
});
export type PolygraphQueueQuery = z.output<typeof polygraphQueueQuerySchema>;

export const polygraphQueueItemSchema = z
  .strictObject({
    applicationId: z.uuid(),
    candidateId: z.uuid(),
    candidateName: z.string().nullable(),
    vacancyNumber: z.string(),
    vacancyTitle: z.string(),
    state: z.enum(POLYGRAPH_STATES),
    scheduledAt: z.iso.datetime().nullable(),
    hrName: z.string().nullable(),
  })
  .meta({ id: 'PolygraphQueueItem' });
export type PolygraphQueueItem = z.output<typeof polygraphQueueItemSchema>;

export const polygraphQueueSchema = z
  .strictObject({
    items: z.array(polygraphQueueItemSchema).max(POLYGRAPH_QUEUE_PAGE),
    nextCursor: z.string().nullable(),
    nothingToReview: z.boolean().meta({
      description:
        'The first page is empty while a Head HR still has candidates at the polygraph stage.',
    }),
  })
  .meta({ id: 'PolygraphQueue' });
export type PolygraphQueue = z.output<typeof polygraphQueueSchema>;
