import { z } from 'zod';
import { POLYGRAPH_QUEUE_PAGE, POLYGRAPH_STATES } from '../polygraph-options';

const instant = z.iso.datetime({ precision: 6 });

const isInstant = (value: string) =>
  !value.startsWith('0000') && instant.safeParse(value).success;

const isCursor = (value: string) => {
  const [group, time, entry, id, ...rest] = value.split('_');
  return (
    rest.length === 0 &&
    (group === '0' || group === '1') &&
    (time === 'infinity' || isInstant(time ?? '')) &&
    isInstant(entry ?? '') &&
    z.uuid().safeParse(id).success
  );
};

export const POLYGRAPH_QUEUE_EMPTY_REASONS = [
  'NONE_AT_STAGE',
  'NOTHING_TO_REVIEW',
  'NONE_ASSIGNED',
] as const;

export const polygraphQueueQuerySchema = z.strictObject({
  cursor: z
    .string()
    .max(128)
    .refine(isCursor, { message: 'invalid_cursor' })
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
    emptyReason: z.enum(POLYGRAPH_QUEUE_EMPTY_REASONS).nullable().meta({
      description:
        'Why the first page is empty; null when it has rows or for a later page. NOTHING_TO_REVIEW: a Head HR still has candidates at the polygraph stage. NONE_ASSIGNED: an HR still has candidates at the stage in their verticals, none for them (D262).',
    }),
  })
  .meta({ id: 'PolygraphQueue' });
export type PolygraphQueue = z.output<typeof polygraphQueueSchema>;
