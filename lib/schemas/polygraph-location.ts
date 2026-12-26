import { z } from 'zod';
import {
  POLYGRAPH_ADDRESS_MAX,
  POLYGRAPH_CITY_MAX,
  POLYGRAPH_DIRECTIONS_MAX,
  POLYGRAPH_PLACE_NAME_MAX,
} from '../polygraph-options';
import { line } from './polygraph';
import { multilineText } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

const fields = {
  name: line(POLYGRAPH_PLACE_NAME_MAX),
  city: line(POLYGRAPH_CITY_MAX),
  address: line(POLYGRAPH_ADDRESS_MAX),
  directions: multilineText(POLYGRAPH_DIRECTIONS_MAX).nullable().meta({
    description: 'Optional; an empty string is stored as null.',
  }),
};

export const polygraphLocationParamsSchema = z.object({ locationId: uuid });

export const createPolygraphLocationSchema = z
  .strictObject({ ...fields, directions: fields.directions.optional() })
  .meta({ id: 'CreatePolygraphLocation' });
export type CreatePolygraphLocationInput = z.input<
  typeof createPolygraphLocationSchema
>;

export const patchPolygraphLocationSchema = z
  .strictObject({
    expectedVersion,
    name: fields.name.optional(),
    city: fields.city.optional(),
    address: fields.address.optional(),
    directions: fields.directions.optional(),
    isActive: z.boolean().optional().meta({
      description: 'false switches the place off, true switches it on.',
    }),
  })
  .refine(
    (input) =>
      Object.entries(input).some(
        ([key, value]) => key !== 'expectedVersion' && value !== undefined,
      ),
    { path: ['name'], message: 'nothing_to_change' },
  )
  .meta({
    id: 'PatchPolygraphLocation',
    description:
      'At least one field besides `expectedVersion` is required. A request that changes nothing is a no-op: 200, no version bump, no audit row.',
  });
export type PatchPolygraphLocationInput = z.input<
  typeof patchPolygraphLocationSchema
>;

const option = {
  id: z.uuid(),
  name: z.string(),
  city: z.string(),
  address: z.string(),
  directions: z.string().nullable(),
};

export const polygraphLocationSchema = z
  .strictObject({
    ...option,
    isActive: z.boolean(),
    version: z.number().int().positive(),
  })
  .meta({ id: 'PolygraphLocation' });
export type PolygraphLocation = z.infer<typeof polygraphLocationSchema>;

export const polygraphLocationListSchema = z
  .strictObject({ items: z.array(polygraphLocationSchema) })
  .meta({ id: 'PolygraphLocationList' });
export type PolygraphLocationList = z.infer<typeof polygraphLocationListSchema>;

export const polygraphLocationOptionsSchema = z
  .strictObject({ items: z.array(z.strictObject(option)) })
  .meta({ id: 'PolygraphLocationOptions' });
export type PolygraphLocationOptions = z.infer<
  typeof polygraphLocationOptionsSchema
>;
