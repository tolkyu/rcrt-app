import { eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { polygraphLocation } from '../db/schema';

const option = {
  id: polygraphLocation.id,
  name: polygraphLocation.name,
  city: polygraphLocation.city,
  address: polygraphLocation.address,
  directions: polygraphLocation.directions,
};

const columns = {
  ...option,
  isActive: polygraphLocation.isActive,
  version: polygraphLocation.version,
};

const byName = [
  sql`${polygraphLocation.name} collate "uk-UA-x-icu"`,
  polygraphLocation.id,
] as const;

export function listLocations(db: DbExecutor) {
  return db
    .select(columns)
    .from(polygraphLocation)
    .orderBy(...byName);
}

export function listActiveLocations(db: DbExecutor) {
  return db
    .select(option)
    .from(polygraphLocation)
    .where(eq(polygraphLocation.isActive, true))
    .orderBy(...byName);
}

export async function readLocation(db: DbExecutor, id: string) {
  const [row] = await db
    .select(columns)
    .from(polygraphLocation)
    .where(eq(polygraphLocation.id, id))
    .limit(1);
  return row ?? null;
}

export async function lockLocation(db: DbExecutor, id: string) {
  const [row] = await db
    .select(columns)
    .from(polygraphLocation)
    .where(eq(polygraphLocation.id, id))
    .for('no key update')
    .limit(1);
  return row ?? null;
}

interface LocationFields {
  readonly name: string;
  readonly city: string;
  readonly address: string;
  readonly directions: string | null;
}

export async function insertLocation(
  db: DbExecutor,
  values: LocationFields & { readonly id: string },
  now: Date,
) {
  const [row] = await db
    .insert(polygraphLocation)
    .values({ ...values, createdAt: now, updatedAt: now })
    .returning(columns);
  return row!;
}

export async function updateLocation(
  db: DbExecutor,
  id: string,
  changes: Partial<LocationFields & { readonly isActive: boolean }>,
  now: Date,
) {
  const [row] = await db
    .update(polygraphLocation)
    .set({
      ...changes,
      updatedAt: now,
      version: sql`${polygraphLocation.version} + 1`,
    })
    .where(eq(polygraphLocation.id, id))
    .returning(columns);
  return row!;
}
